import { DefaultSession } from 'next-auth';

declare module 'next-auth' {
  interface Session {
    user: {
      id: string;
      role: 'admin' | 'user';
      plan?: string;
      trialEndsAt?: string | null;
      features?: Record<string, boolean>;
    } & DefaultSession['user'];
  }

  interface User {
    role: 'admin' | 'user';
    plan?: string;
    trialEndsAt?: string | null;
    features?: Record<string, boolean>;
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    id: string;
    role: 'admin' | 'user';
    plan?: string;
    trialEndsAt?: string | null;
    features?: Record<string, boolean>;
  }
}
