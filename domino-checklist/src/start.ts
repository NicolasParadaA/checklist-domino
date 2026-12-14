const path = window.location.pathname

if (path === '/preveo' || path.startsWith('/preveo/')) {
  void import('./preveo/main')
} else {
  void import('./main')
}
