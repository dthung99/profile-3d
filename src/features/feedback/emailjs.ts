/**
 * EmailJS (same service and template as the old portfolio): the template takes
 * user_name, user_email and message. The public key is meant to be public;
 * restrict it to the site's domains in the EmailJS dashboard.
 */
const EMAILJS = {
  service: 'service_4h5p3s5',
  template: 'template_lnwhwiq',
  publicKey: 'U_Th0NBtgIpfKATax',
} as const;

export interface Mail {
  user_name: string;
  user_email: string;
  message: string;
}

/** Send one email to the site owner. Throws with a short reason when it fails. */
export async function sendMail(mail: Mail): Promise<void> {
  const res = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      service_id: EMAILJS.service,
      template_id: EMAILJS.template,
      user_id: EMAILJS.publicKey,
      template_params: mail,
    }),
  });
  if (!res.ok) throw new Error((await res.text().catch(() => '')) || `HTTP ${res.status}`);
}
