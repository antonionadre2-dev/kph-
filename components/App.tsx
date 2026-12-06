import React, { useState, useEffect, useRef, useCallback, lazy, Suspense, Component, ReactNode } from 'react';
import { useTranslation } from '../i18n';
import { parsePath } from '../src/routing/router';
import { toLegacyPath } from '../src/routing/site-paths';
import { readPrivateCart, writePrivateCart } from '../src/booking/privateStorage';
import Header from './Header';
import ApprovedHome from './home/ApprovedHome';
import SignedOutNotice from './account/SignedOutNotice';
import ApprovedHeader from './home/ApprovedHeader';
import { clientSeoState, protectPrivateHead, createClientSeoScheduler } from '../src/seo/client-state';
import {AccountLocaleBoundary} from './account/AccountLocaleBoundary';
import {accountPrivateMetadata,loadAccountLocale,type AccountPrivateRoute} from './account/account-locale';
import {syncAccountHead} from '../src/account/private-head';
import { LOCALE_LOCATION_EVENT, languageFromSearch, localizedNavigationUrl, type SiteLanguage } from '../src/locale';
import Footer from './Footer';
import MinimalAccountFooter from './account/MinimalAccountFooter';
import { useAuth } from './Auth';
import NotFoundPage from './NotFoundPage';

// Helper for lazy loading modules with auto-retry on chunk load failures (e.g., stale bundle hashes)
const lazyWithRetry = <T extends { default: React.ComponentType<any> }>(
  factory: () => Promise<T>
) =>
  lazy(async () => {
    const pageKey = 'chunk_reload_' + window.location.pathname;
    const pageHasBeenReloaded = sessionStorage.getItem(pageKey);
    try {
      const module = await factory();
      sessionStorage.removeItem(pageKey);
      return module;
    } catch (error) {
      if (!pageHasBeenReloaded) {
        sessionStorage.setItem(pageKey, 'true');
        window.location.reload();
        return new Promise<T>(() => {}); // Wait for reload to avoid unhandled rejections
      }
      throw error;
    }
  });


const FloatingMascot = lazyWithRetry(() => import('./FloatingMascot'));
const CookieConsent = lazyWithRetry(() => import('./CookieConsent'));

// Lazy imports for subpages to reduce initial bundle size and enable route-based code splitting
const CalculatorRoute = lazyWithRetry(() => import('./calculator/CalculatorRoute'));
const CustomerAccessRoute = lazyWithRetry(() => import('./calculator/CustomerAccessRoute'));
const SeoServiceCityPage = lazyWithRetry(() => import('./SeoServiceCityPage'));
const AboutPage = lazyWithRetry(() => import('./about/ApprovedAbout'));
const ApprovedServices = lazyWithRetry(() => import('./services/ApprovedServices'));
const MovingServicesPage = lazyWithRetry(() => import('./home/MovingServicesPage'));
const TenancyGuidePage = lazyWithRetry(() => import('./TenancyGuidePage'));
const LoginPage = lazyWithRetry(() => import('./LoginPage'));
const RegisterPage = lazyWithRetry(() => import('./RegisterPage'));
const KrakenAuthActionPage = lazyWithRetry(() => import('./account/KrakenAuthActionPage'));
const ConnectedInvoicePaymentPage = lazyWithRetry(() => import('./ConnectedInvoicePaymentPage'));
const Dashboard = lazyWithRetry(() => import('./account/AccountDashboard'));
const GDPRPage = lazyWithRetry(() => import('./GDPRPage'));
const TermsPage = lazyWithRetry(() => import('./TermsPage'));
const ImpressumPage = lazyWithRetry(() => import('./ImpressumPage'));
const KontaktPage = lazyWithRetry(() => import('./KontaktPage'));
const ReviewInvitePage = lazyWithRetry(() => import('./ReviewInvitePage'));
const RegionHubPage = lazyWithRetry(() => import('./RegionHubPage').then(m => ({ default: m.RegionHubPage })));
const CoverageHubPage = lazyWithRetry(() => import('./CoverageHubPage'));

interface ChunkErrorBoundaryProps {
  children: ReactNode;
}

interface ChunkErrorBoundaryState {
  hasError: boolean;
}

// Error boundary to catch lazy import failure and display a fallback
class ChunkErrorBoundary extends Component<ChunkErrorBoundaryProps, ChunkErrorBoundaryState> {
  declare props: ChunkErrorBoundaryProps;
  declare state: ChunkErrorBoundaryState;

  constructor(props: ChunkErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ChunkErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: any) {
    console.warn('Caught chunk loading error in ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 p-6 text-center font-sans">
          <div className="w-16 h-16 mb-4 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600 text-2xl font-bold shadow-sm">
            ↻
          </div>
          <h2 className="text-xl font-bold text-slate-800 mb-2">Inhalt wird geladen...</h2>
          <p className="text-sm text-slate-600 max-w-sm mb-6 leading-relaxed">
            Eine Aktualisierung ist verfügbar. Bitte laden Sie die Seite neu, um die neuesten Inhalte zu sehen.
          </p>
          <button
            onClick={() => {
              sessionStorage.clear();
              window.location.reload();
            }}
            className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-xl text-sm transition-all shadow-md active:scale-95"
          >
            Seite neu laden
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// Loading fallback
const PageLoader = () => (
  <div className="min-h-screen flex items-center justify-center bg-slate-50">
    <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
  </div>
);

function changeLocation(target: string, language: SiteLanguage, replace = false) {
  const destination = localizedNavigationUrl(target, window.location.href, language);
  const current = window.location.pathname + window.location.search + window.location.hash;
  if (destination !== current) {
    if (replace) window.history.replaceState(window.history.state, '', destination);
    else window.history.pushState(null, '', destination);
  }
  window.dispatchEvent(new Event(LOCALE_LOCATION_EVENT));
  return new URL(destination, window.location.origin);
}

const PATH_TO_PAGE_MAP: Record<string, string> = {
  '/': 'home',
  '/quote': 'consultation',
  '/quote-demo': 'calculator-demo',
  '/customer-access': 'customer-access',
  '/about': 'about',
  '/ueber-kraken': 'about',
  '/services': 'services-page',
  '/leistungen': 'approved-services',
  '/kleine-umzuege': 'moving-services',
  '/commercial': 'commercial-services',
  '/careers': 'careers',
  '/sustainability': 'sustainability-page',
  '/our-story': 'our-story',
  '/blog': 'blog',
  '/blog/wohnungsabgabe-zurich-perfekte-uebergabe': 'blog',
  '/blog/iot-smart-facility-management-schweizer-bueros': 'blog',
  '/comic': 'comic-page',
  '/comic-shop': 'comic-shop',
  '/gdpr': 'gdpr',
  '/terms': 'terms',
  '/hse': 'hse',
  '/impressum': 'impressum',
  '/imprint': 'impressum',
  '/kontakt': 'kontakt',
  '/login': 'login',
  '/register': 'register',
  '/auth/action': 'auth-action',
  '/dashboard': 'dashboard',
  '/admin': 'admin',
  '/review-invite': 'review-invite',
  '/reviews': 'review-invite',
  '/reviewsvip': 'review-invite',
  '/dejar-opinion': 'review-invite',
};

const PAGE_TO_PATH_MAP: Record<string, string> = {
  'home': '/',
  'consultation': '/quote',
  'calculator-demo': '/quote-demo',
  'customer-access': '/customer-access',
  'about': '/about',
  'services-page': '/services',
  'approved-services': '/leistungen',
  'moving-services': '/kleine-umzuege',
  'commercial-services': '/commercial',
  'careers': '/careers',
  'sustainability-page': '/sustainability',
  'our-story': '/our-story',
  'blog': '/blog',
  'comic-page': '/comic',
  'comic-shop': '/comic-shop',
  'gdpr': '/gdpr',
  'terms': '/terms',
  'hse': '/hse',
  'impressum': '/impressum',
  'kontakt': '/kontakt',
  'login': '/login',
  'register': '/register',
  'auth-action': '/auth/action',
  'dashboard': '/dashboard',
  'admin': '/admin',
  'review-invite': '/reviews',
  'tenancy-hub': '/umzugsreinigung',
  'tenancy-checklist': '/ratgeber/wohnungsabgabe-zuerich-checkliste',
};


const App: React.FC = () => {
  const { language, t } = useTranslation();
  const [seoUrl, setSeoUrl] = useState(() => typeof window !== 'undefined' ? window.location.pathname + window.location.search : '/');
  useEffect(() => {
    const syncSeoUrl = () => setSeoUrl(window.location.pathname + window.location.search);
    window.addEventListener('popstate', syncSeoUrl);
    window.addEventListener(LOCALE_LOCATION_EVENT, syncSeoUrl);
    return () => {
      window.removeEventListener('popstate', syncSeoUrl);
      window.removeEventListener(LOCALE_LOCATION_EVENT, syncSeoUrl);
    };
  }, []);
  const [page, setPage] = useState(() => {
    const currentPath = typeof window !== 'undefined' ? window.location.pathname : '/';
    return parsePath(currentPath).page;
  });
  const [seoCityId, setSeoCityId] = useState(() => {
    const currentPath = typeof window !== 'undefined' ? window.location.pathname : '/';
    return parsePath(currentPath).cityId;
  });
  const [seoServiceId, setSeoServiceId] = useState(() => {
    const currentPath = typeof window !== 'undefined' ? window.location.pathname : '/';
    return parsePath(currentPath).serviceId;
  });
  const { user, loading: authLoading } = useAuth();
  
  const [mounted, setMounted] = useState(false);
  const [dashboardReady,setDashboardReady]=useState(false);
  useEffect(()=>{if(page!=='dashboard')setDashboardReady(false);},[page]);
  
  // Persistent Cart State
  const [cart, setCart] = useState<any[]>(() => readPrivateCart());
  const persistedCartRef = useRef(JSON.stringify(cart));

  // Load cart, set mounted state and force scroll to top on mount
  useEffect(() => {
    setMounted(true);
    if (typeof window !== 'undefined') {
      if ('scrollRestoration' in window.history) {
        window.history.scrollRestoration = 'manual';
      }
      if (!window.location.hash) window.scrollTo(0, 0);
    }
  }, []);

  // Persist only changed anonymous service choices; a reload does not extend retention.
  useEffect(() => {
    const snapshot = JSON.stringify(cart);
    if (snapshot === persistedCartRef.current) return;
    writePrivateCart(cart);
    persistedCartRef.current = snapshot;
  }, [cart]);

  // Synchronize state with URL on popstate and initial load
  useEffect(() => {
    const handleLocationChange = () => {
      const currentPath = window.location.pathname;

      const parsed = parsePath(currentPath);
      const targetPage = parsed.page;
      
      setSeoCityId(parsed.cityId);
      setSeoServiceId(parsed.serviceId);
      
      // Private routes resolve Firebase identity inside their own boundary.
      // A local review flag cannot grant or remove access to account records.
      setPage(targetPage);
      if (!window.location.hash) window.scrollTo(0, 0);
    };

    window.addEventListener('popstate', handleLocationChange);
    
    // Process on mount or when user changes
    handleLocationChange();

    return () => {
      window.removeEventListener('popstate', handleLocationChange);
    };
  }, [user, authLoading]);

  // Clean up review user flag when logged out
  useEffect(() => {
    if (!user) {
      localStorage.removeItem('kraken_review_user');
    }
  }, [user]);

  // Set review flag if page is review invite
  useEffect(() => {
    if (page === 'review-invite') {
      localStorage.setItem('kraken_review_user', 'true');
    }
  }, [page]);

  const handleNavigate = useCallback((targetPage: string) => {
    if (targetPage.startsWith('/')) {
      const destination = changeLocation(targetPage, language);
      const parsed = parsePath(destination.pathname);
      setSeoCityId(parsed.cityId);
      setSeoServiceId(parsed.serviceId);
      setPage(parsed.page);
      if (!window.location.hash) window.scrollTo(0, 0);
      return;
    }

    
    const targetPath = PAGE_TO_PATH_MAP[targetPage] || '/';
    changeLocation(targetPath, language);
    setPage(targetPage);
    if (!window.location.hash) window.scrollTo(0, 0);
  }, [language, user]);

  // The server head is authoritative on arrival; load page metadata only for a stale SPA head.
  const seoScheduler=useRef<ReturnType<typeof createClientSeoScheduler>|null>(null);
  if(!seoScheduler.current)seoScheduler.current=createClientSeoScheduler(()=>import('../src/seo/client'),()=>window.location.pathname+window.location.search);
  React.useEffect(() => {
    const path=window.location.pathname+window.location.search;
    const publicHost=['krakenpfm.ch','www.krakenpfm.ch'].includes(window.location.hostname);
    if(['login','register','dashboard'].includes(page)){
      let active=true;
      protectPrivateHead(document,clientSeoState(path,language,publicHost));
      // Download the private screen and its locale concurrently; the gate still
      // prevents any untranslated screen from rendering before its copy is ready.
      const screen=page==='dashboard'?import('./account/AccountDashboard'):page==='register'?import('./RegisterPage'):import('./LoginPage');
      void screen.catch(()=>{});
      void loadAccountLocale(language).then(()=>{
        if(active&&window.location.pathname+window.location.search===path)syncAccountHead(document,path,language,accountPrivateMetadata(language,('/'+page) as AccountPrivateRoute),publicHost);
      }).catch(()=>{});
      return()=>{active=false;};
    }
    return seoScheduler.current!.synchronize(path,language,document,publicHost);
  },[page,language,seoCityId,seoServiceId,seoUrl]);

  const renderPage = () => {
    return (
      <ChunkErrorBoundary>
        <Suspense fallback={<PageLoader />}>
        {(() => {
          switch (page) {
            case 'about':
              return <AboutPage onNavigate={handleNavigate} />;
            case 'approved-services':
              return <ApprovedServices onNavigate={handleNavigate} />;
            case 'moving-services':
              return <MovingServicesPage onNavigate={handleNavigate} />;
            case 'tenancy-hub':
              return <TenancyGuidePage />;
            case 'tenancy-checklist':
              return <TenancyGuidePage guide />;
            case 'review-invite':
              return <ReviewInvitePage onNavigate={handleNavigate} />;
            case 'redirecting':
              return (
                <div id="redirect-loading-screen" className="flex flex-col items-center justify-center min-h-[90vh] bg-[#001A3D] text-white p-6 text-center">
                  <div className="relative w-20 h-20 mb-6">
                    <div className="absolute inset-0 rounded-full border-4 border-white/10"></div>
                    <div className="absolute inset-0 rounded-full border-4 border-t-blue-500 border-r-blue-500 animate-spin"></div>
                  </div>
                  <h2 className="text-2xl font-bold mb-2">Redireccionando a Google Reviews</h2>
                  <p className="text-white/60 max-w-sm">Si no te redirecciona automáticamente en unos segundos, haz clic en el siguiente enlace:</p>
                  <a href="https://search.google.com/local/writereview?placeid=ChIJw_vX3CgQkEcR_VMyRUpGfK4" className="mt-4 px-6 py-3 bg-blue-600 hover:bg-blue-500 rounded-full font-medium transition-colors text-sm text-white inline-block">
                    ⭐️ Enlace Directo Google Reviews
                  </a>
                </div>
              );
            case 'clients':
              return <LoginPage onNavigate={handleNavigate} />;
            case 'dashboard':
              return <Dashboard onNavigate={handleNavigate} onReady={setDashboardReady} />;
            case 'admin':
              return <Dashboard admin onNavigate={handleNavigate} />;
            case 'login':
              return <LoginPage onNavigate={handleNavigate} />;
            case 'register':
              return <RegisterPage onNavigate={handleNavigate} />;
            case 'auth-action':
              return <KrakenAuthActionPage />;
            case 'invoice-payment':
              return <ConnectedInvoicePaymentPage />;
            case 'consultation':
              return <CalculatorRoute onNavigate={handleNavigate} cart={cart} />;
            case 'calculator-demo':
              return <CalculatorRoute onNavigate={handleNavigate} preview />;
            case 'customer-access':
              return <CustomerAccessRoute onNavigate={handleNavigate} />;
            case 'gdpr':
              return <GDPRPage />;
            case 'terms':
              return <TermsPage onNavigate={handleNavigate} />;
            case 'impressum':
              return <ImpressumPage onNavigate={handleNavigate} />;
            case 'kontakt':
              return <KontaktPage onNavigate={handleNavigate} />;
            case 'region-hub':
              return <RegionHubPage regionId={seoCityId as any} onNavigate={handleNavigate} />;
            case 'seo-landing':
              return <SeoServiceCityPage cityId={seoCityId} serviceId={seoServiceId} onNavigate={handleNavigate} />;
            case 'coverage-hub':
              return <CoverageHubPage onNavigate={handleNavigate} />;
            case '404':
              return <NotFoundPage />;
            case 'home':
            default:
              return <ApprovedHome onNavigate={handleNavigate} />;
          }
        })()}
      </Suspense>
    </ChunkErrorBoundary>
  );
};

  const isReviewPage = page === 'review-invite';
  const isEmailActionPage = page === 'auth-action' || page === 'invoice-payment';
  const isAccountPage = ['login','register','dashboard','admin','customer-access','auth-action','invoice-payment'].includes(page);
  const isLocalSeo = ['region-hub', 'municipality-page', 'coverage-hub', 'seo-landing','tenancy-hub','tenancy-checklist'].includes(page);
  const isApprovedHome = isLocalSeo || ['home', 'approved-services', 'moving-services', 'about', 'kontakt', 'consultation', 'calculator-demo', 'customer-access'].includes(page);

  return (
    <div className="bg-slate-50 text-gray-800 relative">
      {mounted && !isReviewPage && !isAccountPage && (
        <Suspense fallback={null}>
          <FloatingMascot currentPage={page} cart={cart} onNavigate={handleNavigate} seoCityId={seoCityId} />
        </Suspense>
      )}
      
      {!isReviewPage && !isApprovedHome && !isAccountPage && <Header onNavigate={handleNavigate} currentPage={page as any} />}
      {isLocalSeo && <div className="kraken-home"><ApprovedHeader onNavigate={handleNavigate} page={page === 'tenancy-hub' ? 'moveout' : 'local'} /></div>}
      {page==='home'&&<SignedOutNotice/>}
      {isAccountPage ? <AccountLocaleBoundary language={language}>{renderPage()}</AccountLocaleBoundary> : renderPage()}
      {page==='login'||page==='register' ? <MinimalAccountFooter/> : !isEmailActionPage && (page!=='dashboard'||dashboardReady) && <Footer onNavigate={handleNavigate} contactPage={page === 'kontakt'} />}
      {mounted && !isReviewPage && !isEmailActionPage && (
        <Suspense fallback={null}>
          <CookieConsent onNavigate={handleNavigate} />
        </Suspense>
      )}
      
      <style>{`
        @keyframes float {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-10px); }
        }
        .animate-float {
          animation: float 4s ease-in-out infinite;
        }
      `}</style>
    </div>
  );
};

export default App;
