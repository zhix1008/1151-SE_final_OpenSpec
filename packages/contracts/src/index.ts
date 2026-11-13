export type Role = 'teacher' | 'student' | 'projector';
export interface Health { status: 'ok'; database: 'connected'; }
export interface ApiError { code: string; message: string; }
