// Is this address a signed-in page of `host`? Only the host and path count: after a sign-in JLC adds its tracking to the address
// (?up_spm=Jlcpcb.Loginpage.1003), and reading "login" there called a signed-in account signed out.
export function signedInUrl(url, host, path = '/') {
  let u; try { u = new URL(url); } catch { return false; }
  return u.protocol === 'https:' && u.host === host && u.pathname.startsWith(path) && !/passport|login|signin/i.test(u.host + u.pathname);
}
