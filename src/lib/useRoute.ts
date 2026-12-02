import { useEffect, useState } from 'react';

// Rutas con "#/…": funcionan en cualquier hosting estático sin configurar el servidor.
export type Route = '/' | '/entrar' | '/registro' | '/recuperar' | '/privacidad' | '/terminos';
const ROUTES: Route[] = ['/', '/entrar', '/registro', '/recuperar', '/privacidad', '/terminos'];

function read(): Route {
  // Los enlaces de Supabase traen "#access_token=…": eso no es una ruta.
  const hash = window.location.hash.startsWith('#/') ? window.location.hash.slice(1) : '/';
  return (ROUTES as string[]).includes(hash) ? (hash as Route) : '/';
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(read);
  useEffect(() => {
    const onChange = () => { setRoute(read()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

export function go(route: Route) {
  window.location.hash = route;
}
