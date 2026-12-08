import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { authService } from '../../services/authService';
import AuthLoader from '../../components/common/AuthLoader';
import { marketAuthPath, useMarketAccessIntent } from '../../hooks/useMarketAccessIntent';
import { apiErrorMessage } from '../../utils/apiErrorMessage';
import { userFacingMessage } from '../../lib/userFacingMessage';

type Status = 'loading' | 'success' | 'error';

const VerifyEmail = () => {
  const { token: pathToken } = useParams<{ token: string }>();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const fragmentParams = new URLSearchParams(location.hash.startsWith('#') ? location.hash.slice(1) : location.hash);
  const token = searchParams.get('token') ?? pathToken ?? fragmentParams.get('token');
  const proxyInspectorVerification = searchParams.get('role') === 'proxy_inspector';
  const navigate = useNavigate();
  const marketRedirect = useMarketAccessIntent();
  const loginPath = marketAuthPath(proxyInspectorVerification ? '/login?role=proxy_inspector' : '/login', marketRedirect);
  const [status, setStatus] = useState<Status>(token ? 'loading' : 'error');
  const [message, setMessage] = useState(token ? '' : 'This verification link is incomplete. Request a new link.');
  const [countdown, setCountdown] = useState(3);
  // Prevents React StrictMode's double-invocation from firing two API calls.
  // The token is a one-time secret; a second request would return "already used".
  const hasFired = useRef(false);

  useEffect(() => {
    if (hasFired.current) return;
    hasFired.current = true;

    if (!token) {
      return;
    }

    authService
      .verifyEmail(token)
      .then((res) => {
        setStatus('success');
        setMessage(userFacingMessage(res.message, { fallback: 'Your email has been verified. You can now sign in.' }));
      })
      .catch((err: unknown) => {
        setStatus('error');
        setMessage(apiErrorMessage(err, 'We could not verify your email. Please request a new link.'));
      });
  }, [token]);

  // Auto-redirect to login after successful verification
  useEffect(() => {
    if (status !== 'success') return;

    const interval = setInterval(() => {
      setCountdown((c) => {
        if (c <= 1) {
          clearInterval(interval);
          navigate(loginPath, { replace: true });
          return 0;
        }
        return c - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [status, navigate, loginPath]);

  if (status === 'loading') return <AuthLoader />;

  return (
    <div
      className="auth-experience min-h-screen flex flex-col items-center justify-center px-6 py-12"
    >
      <div className="auth-form-card w-full max-w-md p-8 text-center sm:p-10">
        <Link
          to="/"
          className="text-2xl font-black tracking-tighter text-slate-900 mb-8 block"
          style={{ fontFamily: 'Manrope, sans-serif' }}
        >
          REALTIQ
        </Link>

        {status === 'success' ? (
          <>
            <div className="w-16 h-16 rounded-full bg-surface-container-low flex items-center justify-center mx-auto mb-6">
              <span className="material-symbols-outlined text-primary text-3xl">check_circle</span>
            </div>
            <h1
              className="text-2xl font-extrabold text-slate-900 tracking-tight mb-3"
              style={{ fontFamily: 'Manrope, sans-serif' }}
            >
              Email Verified
            </h1>
            <p className="text-slate-500 text-sm leading-relaxed mb-2">
              {message || 'Email verified successfully. You can now log in.'}
            </p>
            <p className="text-slate-400 text-xs mb-8">
              Redirecting to login in {countdown}s…
            </p>
            <Link
              to={loginPath}
              className="inline-block w-full py-4 rounded-xl text-white font-bold text-sm tracking-tight hover:opacity-90 transition-opacity"
              style={{ background: 'linear-gradient(135deg, #000000 0%, #111c2d 100%)' }}
            >
              Proceed to Login
            </Link>
          </>
        ) : (
          <>
            <div className="w-16 h-16 rounded-full bg-red-100 flex items-center justify-center mx-auto mb-6">
              <span className="material-symbols-outlined text-red-500 text-3xl">error</span>
            </div>
            <h1
              className="text-2xl font-extrabold text-slate-900 tracking-tight mb-3"
              style={{ fontFamily: 'Manrope, sans-serif' }}
            >
              Verification Failed
            </h1>
            <p className="text-slate-500 text-sm leading-relaxed mb-8">
              {message || 'This verification link is invalid or has expired.'}
            </p>
            <div className="space-y-3">
              <Link
                to={loginPath}
                className="inline-block w-full py-4 rounded-xl text-white font-bold text-sm tracking-tight hover:opacity-90 transition-opacity"
                style={{ background: 'linear-gradient(135deg, #000000 0%, #111c2d 100%)' }}
              >
                Back to Login
              </Link>
              <Link
                to={marketAuthPath('/register', marketRedirect)}
                className="inline-block w-full py-4 rounded-xl bg-surface-container-low text-on-surface font-bold text-sm tracking-tight hover:bg-surface-container transition-colors"
              >
                Create New Account
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default VerifyEmail;
