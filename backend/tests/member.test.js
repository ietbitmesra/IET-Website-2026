import { describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import {
    normalizeMemberEmail,
    validateMemberEmail,
    validateMemberName,
    validateHackerRankId,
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
});

describe('Member OAuth endpoints', () => {
    it('requires a HackerRank ID before starting OAuth registration', async () => {
        const response = await request(app)
            .post('/api/member/auth/oauth/google/register')
            .set('Origin', 'http://localhost:5173')
            .send({ hackerRankId: ' ' });

        expect(response.status).toBe(400);
        expect(response.body.success).toBe(false);
        expect(response.body.message).toMatch(/HackerRank ID/);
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
