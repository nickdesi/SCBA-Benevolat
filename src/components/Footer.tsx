import React, { memo } from 'react';

const Footer: React.FC = memo(() => {
  return (
    <footer className="mt-20 py-10 border-t border-slate-200 dark:border-slate-800 bg-gradient-to-b from-slate-50 to-white dark:from-slate-900 dark:to-slate-950 transition-colors">
      <div className="container mx-auto px-4">
        {/* Main Footer Content */}
        <div className="flex flex-col md:flex-row items-center justify-between gap-6">
          {/* Left: Copyright */}
          <p className="text-slate-500 dark:text-slate-400 text-sm flex items-center gap-1">
            Fait avec{' '}
            <span className="text-red-500 animate-pulse" aria-hidden="true">
              ❤️
            </span>{' '}
            pour le Stade Clermontois Basket Auvergne - {new Date().getFullYear()}
          </p>

          {/* Right: Links */}
          <div className="flex items-center gap-3 sm:gap-4 flex-wrap justify-center">
            <a
              href="https://hoops63.desimone.fr/category/u13m2-stade-clermontois/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-slate-500 dark:text-slate-400 hover:text-orange-600 dark:hover:text-orange-400 transition-colors"
              title="Actualités et résultats U13M2 Stade Clermontois sur HOOPS63"
            >
              Actu &amp; résultats U13M2 :{' '}
              <span className="font-semibold underline underline-offset-2">HOOPS63</span>
            </a>

            {/* GitHub Link */}
            <a
              href="https://github.com/nickdesi/SCBA-Benevolat"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600
                                     text-white text-xs font-bold rounded-full transition-all hover:scale-105 shadow-md"
              title="Voir sur GitHub"
            >
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                <path
                  fillRule="evenodd"
                  clipRule="evenodd"
                  d="M12 2C6.477 2 2 6.477 2 12c0 4.42 2.87 8.17 6.84 9.5.5.08.66-.23.66-.5v-1.69c-2.77.6-3.36-1.34-3.36-1.34-.46-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.87 1.52 2.34 1.07 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.92 0-1.11.38-2 1.03-2.71-.1-.25-.45-1.29.1-2.64 0 0 .84-.27 2.75 1.02.79-.22 1.65-.33 2.5-.33.85 0 1.71.11 2.5.33 1.91-1.29 2.75-1.02 2.75-1.02.55 1.35.2 2.39.1 2.64.65.71 1.03 1.6 1.03 2.71 0 3.82-2.34 4.66-4.57 4.91.36.31.69.92.69 1.85V21c0 .27.16.59.67.5C19.14 20.16 22 16.42 22 12A10 10 0 0012 2z"
                />
              </svg>
              GitHub
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
});

Footer.displayName = 'Footer';

export default Footer;
