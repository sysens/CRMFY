export const ALLOWED_DOMAINS = ['gmail.com', 'mail.ru', 'duck.com'];

export function isAllowedEmailDomain(email: string): boolean {
  const domain = email.split('@')[1]?.toLowerCase();
  return ALLOWED_DOMAINS.includes(domain);
}
