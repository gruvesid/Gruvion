import { Context, Next } from 'hono';
import jwt from 'jsonwebtoken';
import { getUserById } from '../services/user';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'user';
  plan?: string;
  features?: string | null;
}

declare module 'hono' {
  interface ContextVariableMap {
    user: AuthUser;
  }
}

export async function authMiddleware(c: Context, next: Next) {
  try {
    const authHeader = c.req.header('Authorization');

    if (!authHeader?.startsWith('Bearer ')) {
      return c.json({ error: 'Unauthorized' }, 401);
    }

    const token = authHeader.substring(7);

    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as {
      sub: string;
      email: string;
      name: string;
      role?: string;
    };

    const user = await getUserById(decoded.sub);

    if (!user || !user.is_active) {
      return c.json({ error: 'User not found' }, 401);
    }

    const u = user as any;
    c.set('user', {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role as 'admin' | 'user',
      plan: u.plan || 'free',
      features: u.features,
    });
    await next();
  } catch (error) {
    console.error('Auth error:', error);
    return c.json({ error: 'Invalid token' }, 401);
  }
}

export async function adminMiddleware(c: Context, next: Next) {
  const user = c.get('user');
  if (user?.role !== 'admin') {
    return c.json({ error: 'Admin access required' }, 403);
  }
  await next();
}

/**
 * Permission-based middleware factory.
 * Permissions follow the format "resource:action" (e.g., "analytics:read", "admin:write").
 * Admin users have all permissions by default.
 * Regular users have basic read permissions.
 */
export function requirePermission(permission: string) {
  return async (c: Context, next: Next) => {
    const user = c.get('user');
    if (!user) {
      return c.json({ error: 'Unauthorized' }, 401);
    }

    // Admins have all permissions
    if (user.role === 'admin') {
      return next();
    }

    const [resource, action] = permission.split(':');

    // Define permission rules for regular users
    const userPermissions: Record<string, string[]> = {
      'analytics': ['read'],
      'knowledge': ['read', 'write'],
      'search': ['read'],
      'collections': ['read', 'write'],
      'workflows': ['read', 'write'],
      'connectors': ['read'],
    };

    const allowedActions = userPermissions[resource] || [];
    if (allowedActions.includes(action)) {
      return next();
    }

    return c.json({ error: `Permission denied: ${permission}` }, 403);
  };
}
