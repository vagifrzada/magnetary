// Disallowed: a dynamic import counts like any other.
export const dynamic = () => import('../beta/internal');
