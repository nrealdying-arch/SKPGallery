module.exports = {
  content: ['./index.html', './js/*.js'],
  theme: {
    extend: {
      fontFamily: { sans: ['Prompt', 'Sarabun', 'system-ui', 'sans-serif'] },
      colors: { brand: { DEFAULT: 'rgb(var(--brand) / <alpha-value>)', dark: 'rgb(var(--brand-dark) / <alpha-value>)' } },
      boxShadow: { soft: '0 4px 20px rgba(30,58,123,.11)' }
    }
  }
};
