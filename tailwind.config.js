/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './*.html',
    './lib/**/*.js',
    './api/**/*.js',
  ],
  // Beri tahu Tailwind tentang kelas dinamis yang dibentuk di JS.
  safelist: [
    'bg-teal-600', 'text-white', 'bg-slate-100', 'text-slate-600',
    'bg-[#D3F4F6]', 'text-teal-900', 'font-semibold', 'text-slate-600', 'font-medium',
    'hidden', 'flex', 'grid',
  ],
  theme: {
    extend: {
      fontFamily: { sans: ['Inter', 'sans-serif'] },
      colors: {
        mintCanvas: '#E2F8F9',
        tealActive: '#D3F4F6',
        tealBrand: '#0D9488',
        cyanAccent: '#06B6D4',
      },
      boxShadow: {
        card: '0 4px 20px -2px rgba(15, 23, 42, 0.05), 0 2px 6px -1px rgba(15, 23, 42, 0.03)',
        cardHover: '0 10px 25px -5px rgba(13, 148, 136, 0.12), 0 4px 10px -2px rgba(15, 23, 42, 0.04)',
      },
    },
  },
  plugins: [],
};
