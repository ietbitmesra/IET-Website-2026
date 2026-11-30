import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import pool from '../src/config/db.js';

describe('Event Management APIs', () => {
    let dummyEventId = null;
    const testSlug = `test-hackathon-${Date.now()}`;
    const agent = request.agent(app);

    beforeAll(async () => {
        // Authenticate agent as dummy admin
        await agent.post('/api/auth/login').send({
            email: 'dummy.25@bitmesra.ac.in',
            password: 'DummyPassword123!',
        });
    });

    afterAll(async () => {
        if (dummyEventId) {
            await pool.query('DELETE FROM public.events WHERE id = $1', [dummyEventId]);
        }
    });

    it('GET /api/events returns 200 and a list of live events', async () => {
        const res = await request(app).get('/api/events');
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(Array.isArray(res.body.events)).toBe(true);
    });

    it('GET /api/events/view/:slugOrId returns 404 for non-existent event', async () => {
        const res = await request(app).get('/api/events/view/non-existent-event-xyz');
        expect(res.status).toBe(404);
        expect(res.body.success).toBe(false);
    });

    it('POST /api/events/admin rejects unauthenticated requests with 401', async () => {
        const res = await request(app).post('/api/events/admin').send({
            title: 'Unauthorized Event',
            description: 'Should fail',
            event_date: 'Tomorrow',
        });
        expect(res.status).toBe(401);
    });

    it('POST /api/events/admin allows logged-in admin to create an event', async () => {
        const res = await agent.post('/api/events/admin').send({
            title: 'IET Algorithmic Hackathon',
            slug: testSlug,
            tagline: 'Code all night',
            description: 'Solve hard problems in competitive programming.',
            event_type: 'Hackathon',
            event_date: '30 NOV 2026',
            venue: 'R&D Building Room 214',
            status: 'live',
        });

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
        expect(res.body.event.title).toBe('IET Algorithmic Hackathon');
        dummyEventId = res.body.event.id;
    });

});
