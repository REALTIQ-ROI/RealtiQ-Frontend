import { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useCart } from '../../contexts/CartContext';
import { useAuth } from '../../contexts/AuthContext';
import useHasScrolled from '../../hooks/useHasScrolled';
import Button from '../ui/Button';
import { useCompare } from '../../contexts/CompareContext';

const navItems = [
  { to: '/', label: 'Home' },
  { to: '/properties', label: 'Properties' },
  { to: '/projects', label: 'Projects' },
  { to: '/partners', label: 'Find a Verified Professional' },
  { to: '/community', label: 'Community' },
  { to: '/about', label: 'About' },
  { to: '/contact', label: 'Contact' },
];

const Navbar = () => {
  const { isAuthenticated, logout, user } = useAuth();
  const { itemCount } = useCart();
  const { propertyIds } = useCompare();
  const links = [...navItems, { to: '/compare', label: `Compare (${propertyIds.length})` }];
  const hasScrolled = useHasScrolled(8);
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const cartPath = isAuthenticated && user?.role === 'buyer' ? '/dashboard/buyer/cart' : '/cart';
  const canUseCart = !isAuthenticated || user?.role === 'buyer';

  return (
    <nav className={`fixed top-0 z-50 w-full border-b backdrop-blur-xl transition-all duration-200 ${hasScrolled ? 'bg-surface/95 border-outline-variant/20 shadow-md shadow-black/5' : 'bg-surface/80 border-transparent'}`}>
      <div className="mx-auto flex max-w-[1800px] items-center justify-between gap-4 px-4 py-3 sm:px-6 sm:py-4">
        <Link to="/" className="font-headline text-xl font-black tracking-tighter text-on-surface">REALTIQ</Link>
        <div className="hidden items-center gap-4 xl:flex">
          {links.map((item) => <NavLink key={item.to} to={item.to} className={({ isActive }) => `font-manrope text-sm font-bold tracking-tight transition-colors ${isActive ? 'border-b-2 border-on-surface pb-1 text-on-surface' : 'text-on-surface-variant hover:text-on-surface'}`}>{item.label}</NavLink>)}
        </div>
        <Link to="/compare" className="ml-auto rounded-lg border border-outline-variant/30 px-3 py-2 text-xs font-bold xl:hidden">Compare ({propertyIds.length})</Link>
        <button type="button" className=" flex h-10 w-10 items-center justify-center rounded-lg xl:hidden" aria-label="Toggle navigation" aria-expanded={open} onClick={() => setOpen((value) => !value)}><span className="material-symbols-outlined">{open ? 'close' : 'menu'}</span></button>
        {isAuthenticated ? (
          <div className="hidden items-center gap-3 xl:flex">
            {canUseCart ? (
              <Link className="relative flex h-10 w-10 items-center justify-center rounded-lg bg-surface-container-low" to={cartPath} aria-label="Service cart">
                <span className="material-symbols-outlined text-lg">shopping_cart</span>
                {itemCount ? <span className="absolute -right-1 -top-1 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold text-on-primary">{itemCount}</span> : null}
              </Link>
            ) : null}
            <Link className="text-sm font-semibold hover:underline" to="/dashboard">Dashboard</Link><Button variant="secondary" onClick={logout}>Logout</Button>
          </div>
        ) : (
          <div className="hidden items-center gap-3 xl:flex">
            <Link className="relative flex h-10 w-10 items-center justify-center rounded-lg bg-surface-container-low" to={cartPath} aria-label="Service cart">
              <span className="material-symbols-outlined text-lg">shopping_cart</span>
              {itemCount ? <span className="absolute -right-1 -top-1 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold text-on-primary">{itemCount}</span> : null}
            </Link>
            <Link to="/login"><Button>Login</Button></Link>
          </div>
        )}
      </div>
      {open ? (
        <div className="max-h-[calc(100dvh-80px)] overflow-y-auto border-t border-outline-variant/20 bg-surface px-4 py-4 xl:hidden" key={location.pathname}>
          <div className="flex flex-col gap-1">
            {links.map((item) => <NavLink key={item.to} to={item.to} onClick={() => setOpen(false)} className={({ isActive }) => `rounded-lg px-4 py-3 text-sm font-bold ${isActive ? 'bg-surface-container-low text-primary' : 'text-on-surface-variant'}`}>{item.label}</NavLink>)}
            {canUseCart ? (
              <Link to={cartPath} onClick={() => setOpen(false)} className="rounded-lg px-4 py-3 text-sm font-bold text-on-surface-variant">
                Service Cart ({itemCount})
              </Link>
            ) : null}
            <Link to={isAuthenticated ? '/dashboard' : '/login'} onClick={() => setOpen(false)} className="mt-2 rounded-lg bg-primary px-4 py-3 text-center text-sm font-bold text-on-primary">{isAuthenticated ? 'Dashboard' : 'Login'}</Link>
            {isAuthenticated ? <button type="button" onClick={() => { logout(); setOpen(false); }} className="rounded-lg px-4 py-3 text-left text-sm font-bold text-error">Logout</button> : null}
          </div>
        </div>
      ) : null}
    </nav>
  );
};

export default Navbar;
