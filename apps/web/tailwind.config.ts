import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        gallery: {
          canvas: '#faf8f5',
          ink: '#171717',
          muted: '#57534e',
          border: '#e7e5e4',
          accent: '#1d4ed8',
          gold: '#b45309',
        },
      },
    },
  },
  plugins: [],
};

export default config;
