export interface User {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  googleId: string | null;
  plan: 'free' | 'pro' | 'enterprise';
  role: 'admin' | 'user';
  approvalStatus: 'pending' | 'approved' | 'rejected';
  isActive: boolean;
  emailVerified: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'user';
}

export interface UserCreateInput {
  email: string;
  name: string;
  avatarUrl?: string;
  googleId?: string;
}

export interface CredentialsSignupInput {
  email: string;
  name: string;
  password: string;
}

export interface CredentialsLoginInput {
  email: string;
  password: string;
}
