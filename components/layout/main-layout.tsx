'use client';

import { mockUser } from '@/lib/mock-data';
import { Sidebar } from './sidebar';

interface MainLayoutProps {
  children: React.ReactNode;
  userRole?: 'student' | 'instructor' | 'admin';
}

export function MainLayout({ children, userRole = 'student' }: MainLayoutProps) {
  return (
    <div className="grid min-h-screen w-full lg:grid-cols-[256px_1fr]">
      <Sidebar userRole={userRole} />
      <div className="flex flex-col bg-[#F2E5D8] min-h-screen">
        <main className="flex-1 overflow-auto p-4 lg:p-6">
          <div className="mx-auto max-w-7xl">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}