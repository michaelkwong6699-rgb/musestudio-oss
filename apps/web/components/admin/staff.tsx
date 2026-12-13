'use client';
import { createContext, useContext } from 'react';
export type Staff = { id: string; email: string; role: string; perms: string[] };
export const StaffCtx = createContext<Staff | null>(null);
export const useStaff = () => useContext(StaffCtx);
