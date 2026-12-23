module.exports = {
  content: ['./index.html', './js/*.js'],
  theme: {
    extend: {
      fontFamily: { sans: ['Prompt', 'Sarabun', 'system-ui', 'sans-serif'] },
      colors: { plum: { DEFAULT: 'rgb(var(--plum) / <alpha-value>)', dark: 'rgb(var(--plum-dark) / <alpha-value>)' } },
      boxShadow: { soft: '0 4px 20px rgba(74,35,70,.09)' }
    }
  }
};
