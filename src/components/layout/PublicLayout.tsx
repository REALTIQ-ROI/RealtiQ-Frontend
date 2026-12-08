import type { ReactNode } from 'react';
import './discovery.css';
import Navbar from './Navbar';
import Footer from './Footer';
import CompareTray from '../compare/CompareTray';

const PublicLayout = ({ children, fullHeight = false }: { children: ReactNode; fullHeight?: boolean }) => {
  return (
    <div className="min-h-screen bg-surface text-on-surface">
      <Navbar />
      <main className={fullHeight ? 'pt-20 sm:pt-24 md:h-dvh md:overflow-hidden' : 'pt-20 sm:pt-24'}>{children}</main>
      <Footer />
      <CompareTray />
    </div>
  );
};

export default PublicLayout;
