// パスキーを新しく作ってよい場所。オーナーの決定（2026-12-19）：本番のドメインだけ。
// 本番のドメインは www.ncontacts.xyz。新しいドメインだけにし、旧ドメイン（contact-murex-three.vercel.app）では作らない。
// テストと開発のため、localhost は例外（パスキーは localhost でも動く）。本番のドメインが変わったら、ここを直す。
export const PRODUCTION_HOST = 'www.ncontacts.xyz';
const DEVELOPMENT_HOSTS = ['localhost'];

export function canCreatePasskey(hostname) {
  return hostname === PRODUCTION_HOST || DEVELOPMENT_HOSTS.includes(hostname);
}
