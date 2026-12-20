export type UserRole = "user" | "admin";
export type AccountStatus = "active" | "disabled";

export type AuthUser = {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: AccountStatus;
  username?: string | null;
  avatarUrl?: string | null;
};
