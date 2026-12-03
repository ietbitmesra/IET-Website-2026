import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { requireTrustedOrigin } from '../config/security.js';
import { requireAdmin, requireLevelOneAdmin } from '../middleware/requireAdmin.js';
import { createAdmin } from '../repositories/admin.repository.js';
import { validateLoginInput } from '../validators/auth.validator.js';
import { validateMemberName } from '../validators/member.validator.js';

const router = Router();

router.get('/dashboard', requireAdmin, (req, res) => {
    res.json({
        success: true,
        message: 'Admin dashboard accessed successfully',
    });
});

router.post('/accounts', requireTrustedOrigin, requireAdmin, requireLevelOneAdmin, async (req, res) => {
    const { name, email, password, adminLevel } = req.body || {};
    const validation = validateLoginInput(req.body);
    if (!validation.valid) {
        return res.status(400).json({ success: false, message: validation.errors[0] });
    }
    if (!validateMemberName(name) || ![1, 2].includes(adminLevel)) {
        return res.status(400).json({ success: false, message: 'Enter a name and select admin level 1 or 2.' });
    }
    if (password.length < 12 || bcrypt.truncates(password)) {
        return res.status(400).json({
            success: false,
            message: 'Use a password of at least 12 characters and at most 72 bytes.',
        });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const admin = await createAdmin({ name: name.trim(), email, passwordHash, adminLevel });
    if (!admin) {
        return res.status(409).json({ success: false, message: 'An account already exists for this email.' });
    }

    return res.status(201).json({ success: true, admin });
});

export default router;
