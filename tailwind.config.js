module.exports = {
  content: ['./index.html', './js/*.js'],
  theme: {
    extend: {
      fontFamily: { sans: ['Prompt', 'Sarabun', 'system-ui', 'sans-serif'] },
      colors: { plum: { DEFAULT: '#4A2346', dark: '#351832' } },
      boxShadow: { soft: '0 4px 20px rgba(74,35,70,.09)' }
    }
  }
};
