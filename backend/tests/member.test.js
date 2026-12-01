import { describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import {
    normalizeMemberEmail,
    validateMemberEmail,
    validateMemberName,
    validateHackerRankId,
    normalizeMemberRollNumber,
    validateMemberRollNumber,
    normalizeMemberBranch,
    validateMemberBranch,
    formatMemberBranchLabel,
    validateOptionalProfileHandle,
    validateMemberDomains,
} from '../src/validators/member.validator.js';

describe('Candidate profile validation', () => {
    it('normalizes and validates OAuth email identities', () => {
        expect(normalizeMemberEmail('  Person@Example.com ')).toBe('person@example.com');
        expect(validateMemberEmail('person@example.com')).toBe(true);
        expect(validateMemberEmail('not-an-email')).toBe(false);
    });

    it('requires a name and HackerRank ID and accepts only supported domains', () => {
        expect(validateMemberName('Ada Lovelace')).toBe(true);
        expect(validateMemberName('  ')).toBe(false);
        expect(validateHackerRankId('ada_l')).toBe(true);
        expect(validateHackerRankId('   ')).toBe(false);
        expect(validateOptionalProfileHandle('')).toBe(true);
        expect(validateOptionalProfileHandle('a'.repeat(256))).toBe(false);
        expect(validateMemberDomains(['CP/DSA', 'Design'])).toBe(true);
        expect(validateMemberDomains(['Other'])).toBe(false);
    });

    it('validates and normalizes roll numbers (BTECH/10XXX/2X) and manual branch inputs', () => {
        expect(normalizeMemberRollNumber('  btech/10555/25  ')).toBe('BTECH/10555/25');
        expect(validateMemberRollNumber('BTECH/10555/25', { required: true })).toBe(true);
        expect(validateMemberRollNumber(' btech/10001/24 ', { required: true })).toBe(true);
        expect(validateMemberRollNumber('', { required: true })).toBe(false);
        expect(validateMemberRollNumber('', { required: false })).toBe(true);
        expect(validateMemberRollNumber('BTECH/12345/25', { required: true })).toBe(false);
        expect(validateMemberRollNumber('BTCH/10555/25', { required: true })).toBe(false);
        expect(validateMemberRollNumber('BTECH/10555/19', { required: true })).toBe(false);

        expect(normalizeMemberBranch('  Computer   Science  ')).toBe('Computer Science');
        expect(validateMemberBranch('Chemical Engineering', { required: true })).toBe(true);
        expect(validateMemberBranch('CSE', { required: true })).toBe(true);
        expect(validateMemberBranch('   ', { required: true })).toBe(false);
        expect(validateMemberBranch('', { required: false })).toBe(true);
        expect(validateMemberBranch('a'.repeat(101), { required: true })).toBe(false);
        expect(formatMemberBranchLabel('CHEM')).toBe('Chemical Engineering');
        expect(formatMemberBranchLabel('CSE')).toBe('Computer Science and Engineering');
    });
});

describe('Member OAuth endpoints', () => {
    it('requires a valid HackerRank ID, Roll Number, and Branch before starting OAuth registration', async () => {
        const missingHackerRank = await request(app)
            .post('/api/member/auth/oauth/google/register')
            .set('Origin', 'http://localhost:5173')
            .send({ hackerRankId: ' ', rollNumber: 'BTECH/10555/25', branch: 'CSE' });

        expect(missingHackerRank.status).toBe(400);
        expect(missingHackerRank.body.success).toBe(false);
        expect(missingHackerRank.body.message).toMatch(/HackerRank ID/);

        const invalidRoll = await request(app)
            .post('/api/member/auth/oauth/google/register')
            .set('Origin', 'http://localhost:5173')
            .send({ hackerRankId: 'ada_hr', rollNumber: 'INVALID-123', branch: 'CSE' });

        expect(invalidRoll.status).toBe(400);
        expect(invalidRoll.body.message).toMatch(/BTECH\/10XXX\/2X/);

        const missingBranch = await request(app)
            .post('/api/member/auth/oauth/google/register')
            .set('Origin', 'http://localhost:5173')
            .send({ hackerRankId: 'ada_hr', rollNumber: 'BTECH/10555/25', branch: '   ' });

        expect(missingBranch.status).toBe(400);
        expect(missingBranch.body.message).toMatch(/branch/i);

        const missingProviderConfig = await request(app)
            .post('/api/member/auth/oauth/google/register')
            .set('Origin', 'http://localhost:5173')
            .send({ hackerRankId: 'ada_hr', rollNumber: ' btech/10555/25 ', branch: 'Mechanical Engineering' });

        // Validation passes even if local OAuth client credentials are absent (503) or configured (200)
        expect([200, 503]).toContain(missingProviderConfig.status);
    });

    it('keeps the member session separate and requires sign-in for profiles', async () => {
        const response = await request(app).get('/api/member/auth/me');
        expect(response.status).toBe(401);
        expect(response.body.message).toBe('Authentication required.');
    });

    it('rejects registration requests from an untrusted website origin', async () => {
        const response = await request(app)
            .post('/api/member/auth/oauth/google/register')
            .set('Origin', 'https://untrusted.example')
            .send({ hackerRankId: 'candidate' });

        expect(response.status).toBe(403);
        expect(response.body.message).toMatch(/trusted website origin/);
    });
});
