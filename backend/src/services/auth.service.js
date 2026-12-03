import bcrypt from 'bcryptjs';
import {
    findAdminByEmail,
    findActiveAdminById,
} from '../repositories/admin.repository.js';

export async function authenticateAdmin(email, password) {
    const admin = await findAdminByEmail(email);

    if (
        !admin
        || !admin.is_active
        || admin.role !== 'admin'
        || typeof admin.password_hash !== 'string'
        || !admin.password_hash
    ) {
        return null;
    }

    const passwordMatches = await bcrypt.compare(
        password,
        admin.password_hash
    );

    if (!passwordMatches) {
        return null;
    }

    return {
        id: admin.id,
        name: admin.name,
        email: admin.email || admin.college_email,
        role: 'admin',
        accountType: 'admin',
        adminLevel: admin.admin_level,
    };
}

export async function getAuthenticatedAdmin(userId) {
    if (!userId) {
        return null;
    }

    const admin = await findActiveAdminById(userId);

    if (!admin || !admin.is_active || admin.role !== 'admin') {
        return null;
    }

    return {
        id: admin.id,
        name: admin.name,
        email: admin.email || admin.college_email,
        role: 'admin',
        accountType: 'admin',
        adminLevel: admin.admin_level,
    };
}
