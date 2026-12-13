const EMAIL_MARK_SVG = '<svg width="18" height="18" viewBox="64 -144 1020 1020" fill="#ff3f1a" aria-hidden="true" style="vertical-align:middle;margin-right:8px;"><path fill-rule="evenodd" d="M 983.011719 297.636719 L 983.011719 217.945312 C 983.011719 184.773438 955.875 157.636719 922.703125 157.636719 L 382.039062 157.636719 L 769.035156 115.402344 L 769.035156 45.1875 C 769.035156 31.355469 763.054688 19.457031 751.953125 11.207031 C 740.855469 2.957031 727.75 0.652344 714.496094 4.648438 L 236.273438 148.558594 C 218.101562 154.023438 206.136719 170.113281 206.136719 189.097656 L 206.136719 325.601562 L 368.621094 325.601562 C 396.472656 325.601562 419.234375 348.382812 419.234375 376.21875 C 419.234375 404.070312 396.453125 426.832031 368.621094 426.832031 L 149.210938 426.832031 C 121.375 426.851562 98.59375 449.628906 98.59375 477.464844 C 98.59375 505.300781 121.375 528.082031 149.210938 528.082031 L 511.636719 528.082031 C 539.488281 528.082031 562.25 550.863281 562.25 578.695312 C 562.25 606.53125 539.46875 629.3125 511.636719 629.3125 L 364.214844 629.3125 C 336.363281 629.3125 313.597656 652.09375 313.597656 679.925781 C 313.597656 707.777344 336.378906 730.542969 364.214844 730.542969 L 922.6875 730.542969 C 955.859375 730.542969 982.996094 703.402344 982.996094 670.234375 L 982.996094 590.542969 L 871.128906 590.542969 C 861.253906 590.542969 853.1875 582.472656 853.1875 572.597656 C 853.1875 562.722656 861.253906 554.65625 871.128906 554.65625 L 1014.261719 554.65625 C 1033.097656 554.65625 1048.472656 539.28125 1048.472656 520.441406 L 1048.472656 367.734375 C 1048.472656 348.898438 1033.113281 333.523438 1014.261719 333.523438 L 809.113281 333.523438 C 799.238281 333.523438 791.15625 325.453125 791.15625 315.578125 C 791.15625 305.703125 799.222656 297.621094 809.113281 297.621094 L 983.011719 297.621094 Z M 803.648438 412.699219 C 786.300781 412.699219 772.234375 426.765625 772.234375 444.113281 C 772.234375 461.460938 786.300781 475.527344 803.648438 475.527344 C 820.992188 475.527344 835.058594 461.460938 835.058594 444.113281 C 835.058594 426.75 820.992188 412.699219 803.648438 412.699219 Z M 728.976562 444.097656 C 728.976562 403.023438 762.574219 369.425781 803.648438 369.425781 L 1012.585938 369.425781 L 1012.585938 518.769531 L 803.648438 518.769531 C 762.589844 518.769531 728.976562 485.167969 728.976562 444.097656 Z M 728.976562 444.097656"/></svg>';

export const escapeHtml = (value: string): string =>
    value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

export interface AuthEmailOptions {
    badge?: string;
    preheader?: string;
    title: string;
    greeting?: string;
    paragraphs: string[];
    buttonText?: string;
    buttonUrl?: string;
    expiryNotice?: string;
    securityNote?: string;
}

const safeHttpUrl = (raw?: string): string =>
    raw && /^https?:\/\//i.test(raw) ? raw.replace(/"/g, '&quot;') : '';

export const renderAuthEmail = (options: AuthEmailOptions): string => {
    const year = new Date().getFullYear();
    const safeTitle = escapeHtml(options.title);
    const safeBadge = options.badge ? escapeHtml(options.badge) : '';
    const safePreheader = escapeHtml(options.preheader || options.paragraphs[0] || options.title);
    const safeGreeting = options.greeting ? escapeHtml(options.greeting) : '';
    const safeButtonText = options.buttonText ? escapeHtml(options.buttonText) : '';
    const safeButtonUrl = safeHttpUrl(options.buttonUrl);
    const safeExpiry = options.expiryNotice ? escapeHtml(options.expiryNotice) : '';
    const safeSecurity = options.securityNote
        ? escapeHtml(options.securityNote)
        : "If you didn't request this email, you can safely ignore it — no changes were made to your account.";

    const bodyParagraphs = options.paragraphs
        .filter((p) => p.trim().length > 0)
        .map(
            (p) =>
                `<p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#cbd5e1;">${escapeHtml(p).replace(/\r?\n/g, '<br>')}</p>`,
        )
        .join('');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="dark light">
  <title>${safeTitle}</title>
</head>
<body style="margin:0;padding:0;background-color:#070a09;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;">
  <span style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">${safePreheader}</span>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#070a09;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background-color:#0e1412;border:1px solid #1e2925;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:28px 32px 22px;border-bottom:1px solid #192420;background:linear-gradient(135deg,#0f1c17 0%,#0b110f 100%);">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td align="left" style="vertical-align:middle;">
                    <span style="display:inline-block;width:10px;height:10px;border-radius:3px;background-color:#ff3f1a;margin-right:8px;vertical-align:middle;"></span>
                    <span style="font-size:18px;font-weight:700;letter-spacing:-0.02em;color:#f8fafc;vertical-align:middle;">fynd.money</span>
                  </td>
                  ${safeBadge ? `<td align="right" style="vertical-align:middle;"><span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:#10b9811f;border:1px solid #10b9814d;color:#34d399;font-size:10px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;">${safeBadge}</span></td>` : ''}
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:32px 32px 28px;">
              <h1 style="margin:0 0 18px;font-size:22px;line-height:1.3;font-weight:700;letter-spacing:-0.02em;color:#f8fafc;">${safeTitle}</h1>
              ${safeGreeting ? `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;font-weight:600;color:#e2e8f0;">${safeGreeting}</p>` : ''}
              ${bodyParagraphs}
              ${safeButtonText && safeButtonUrl ? `
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:26px 0 22px;">
                <tr>
                  <td align="center" style="border-radius:10px;background-color:#10b981;">
                    <a href="${safeButtonUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;font-size:14px;font-weight:700;color:#052e16;text-decoration:none;border-radius:10px;letter-spacing:-0.01em;">${safeButtonText}</a>
                  </td>
                </tr>
              </table>
              ` : ''}
              ${safeExpiry ? `
              <div style="margin:0 0 20px;padding:12px 14px;border-radius:10px;background-color:#121b18;border:1px solid #1f2d28;font-size:13px;line-height:1.5;color:#94a3b8;">
                <strong style="color:#e2e8f0;">Heads up:</strong> ${safeExpiry}
              </div>
              ` : ''}
              ${safeButtonUrl ? `
              <div style="margin:18px 0 0;padding-top:18px;border-top:1px solid #192420;">
                <p style="margin:0 0 6px;font-size:12px;color:#64748b;">Button not working? Copy and paste this link into your browser:</p>
                <p style="margin:0;font-size:12px;line-height:1.5;word-break:break-all;color:#34d399;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;">${safeButtonUrl}</p>
              </div>
              ` : ''}
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px 24px;background-color:#0a0f0d;border-top:1px solid #192420;">
              <p style="margin:0 0 8px;font-size:12px;line-height:1.55;color:#64748b;">${safeSecurity}</p>
              <p style="margin:0;font-size:11px;color:#475569;">&copy; ${year} fynd.money &middot; finds where your money went.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

export const getHtmlEmail = (title: string, message: string, buttonText?: string, buttonUrl?: string) => {
    const paragraphs = message
        .replace(/<br\s*\/?>\s*<br\s*\/?>/gi, '\n\n')
        .replace(/<br\s*\/?>/gi, '\n')
        .split(/\n{2,}/)
        .map((chunk) => chunk.trim())
        .filter(Boolean);

    return renderAuthEmail({
        title,
        paragraphs: paragraphs.length > 0 ? paragraphs : [message],
        buttonText,
        buttonUrl,
    });
};

export type VerificationPageStatus = 'verified' | 'already_verified' | 'expired' | 'invalid' | 'resent';

export interface VerificationPageOptions {
    status: VerificationPageStatus;
    loginUrl: string;
    mobileAppUrl?: string;
    resendToken?: string;
}

export const renderVerificationResultPage = (options: VerificationPageOptions): string => {
    const safeLoginUrl = escapeHtml(options.loginUrl || '/login');
    const safeMobileUrl = options.mobileAppUrl ? escapeHtml(options.mobileAppUrl) : 'fyndmoney://auth/login';
    const safeToken = options.resendToken ? escapeHtml(options.resendToken) : '';

    const copy = {
        verified: {
            badge: 'Email verified',
            badgeColor: '#34d399',
            badgeBg: 'rgba(16,185,129,0.14)',
            badgeBorder: 'rgba(16,185,129,0.35)',
            title: 'Your email is verified',
            description: 'Your fynd.money account is active and ready. Sign in on the web or return to the mobile app to start tracking.',
            iconBg: 'rgba(16,185,129,0.14)',
            iconBorder: 'rgba(16,185,129,0.38)',
            iconColor: '#10b981',
            iconSvg: '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M5 13l4 4L19 7" />',
        },
        already_verified: {
            badge: 'Already active',
            badgeColor: '#34d399',
            badgeBg: 'rgba(16,185,129,0.14)',
            badgeBorder: 'rgba(16,185,129,0.35)',
            title: 'Email already verified',
            description: 'This email address was already confirmed. You can sign in right away.',
            iconBg: 'rgba(16,185,129,0.14)',
            iconBorder: 'rgba(16,185,129,0.38)',
            iconColor: '#10b981',
            iconSvg: '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M5 13l4 4L19 7" />',
        },
        resent: {
            badge: 'Email sent',
            badgeColor: '#34d399',
            badgeBg: 'rgba(16,185,129,0.14)',
            badgeBorder: 'rgba(16,185,129,0.35)',
            title: 'Fresh link on the way',
            description: 'We sent a new verification email to your inbox. Click the new link within 24 hours to activate your account.',
            iconBg: 'rgba(16,185,129,0.14)',
            iconBorder: 'rgba(16,185,129,0.38)',
            iconColor: '#10b981',
            iconSvg: '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />',
        },
        expired: {
            badge: 'Link expired',
            badgeColor: '#fbbf24',
            badgeBg: 'rgba(245,158,11,0.14)',
            badgeBorder: 'rgba(245,158,11,0.35)',
            title: 'Verification link expired',
            description: 'Verification links expire after 24 hours for security. Request a fresh link below to activate your account.',
            iconBg: 'rgba(245,158,11,0.14)',
            iconBorder: 'rgba(245,158,11,0.38)',
            iconColor: '#f59e0b',
            iconSvg: '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 2m6-2a9 9 0 11-18 0 9 9 0 0118 0z" />',
        },
        invalid: {
            badge: 'Invalid link',
            badgeColor: '#f87171',
            badgeBg: 'rgba(239,68,68,0.14)',
            badgeBorder: 'rgba(239,68,68,0.35)',
            title: 'Verification link invalid',
            description: 'This link may have already been used or copied incompletely. Try signing in or request a new verification email from the login screen.',
            iconBg: 'rgba(239,68,68,0.14)',
            iconBorder: 'rgba(239,68,68,0.38)',
            iconColor: '#ef4444',
            iconSvg: '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v3.75m0 3.75h.008v.008H12V16.5zm9-4.5a9 9 0 11-18 0 9 9 0 0118 0z" />',
        },
    }[options.status];

    const isSuccess = options.status === 'verified' || options.status === 'already_verified' || options.status === 'resent';

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(copy.title)} · fynd.money</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px 16px;
      background:
        radial-gradient(circle at 50% 0%, rgba(16, 185, 129, 0.12), transparent 55%),
        #070a09;
      color: #f8fafc;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .card {
      width: 100%;
      max-width: 440px;
      background: #0e1412;
      border: 1px solid #1e2925;
      border-radius: 18px;
      padding: 34px 28px 28px;
      text-align: center;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 14px;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: #e2e8f0;
      margin-bottom: 24px;
    }
    .dot {
      width: 10px;
      height: 10px;
      border-radius: 3px;
      background: #10b981;
    }
    .icon-wrap {
      width: 56px;
      height: 56px;
      margin: 0 auto 18px;
      border-radius: 16px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: ${copy.iconBg};
      border: 1px solid ${copy.iconBorder};
      color: ${copy.iconColor};
    }
    .badge {
      display: inline-block;
      padding: 4px 11px;
      border-radius: 999px;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: ${copy.badgeColor};
      background: ${copy.badgeBg};
      border: 1px solid ${copy.badgeBorder};
      margin-bottom: 12px;
    }
    h1 {
      margin: 0 0 10px;
      font-size: 22px;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: #f8fafc;
    }
    p {
      margin: 0 0 24px;
      font-size: 14px;
      line-height: 1.6;
      color: #94a3b8;
    }
    .actions {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    form { margin: 0; }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 44px;
      border-radius: 10px;
      font-size: 14px;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
      border: 1px solid transparent;
      transition: opacity 0.15s ease, background-color 0.15s ease;
    }
    .btn-primary {
      background: #10b981;
      color: #052e16;
    }
    .btn-primary:hover { opacity: 0.92; }
    .btn-secondary {
      background: #141d1a;
      color: #e2e8f0;
      border-color: #24332d;
    }
    .btn-secondary:hover { background: #1a2622; }
  </style>
</head>
<body>
  <main class="card">
    <div class="brand">${EMAIL_MARK_SVG}fynd.money</div>
    <div class="icon-wrap">
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor">${copy.iconSvg}</svg>
    </div>
    <div class="badge">${escapeHtml(copy.badge)}</div>
    <h1>${escapeHtml(copy.title)}</h1>
    <p>${escapeHtml(copy.description)}</p>
    <div class="actions">
      ${options.status === 'expired' && safeToken ? `
        <form method="POST" action="/api/auth/verify/resend">
          <input type="hidden" name="token" value="${safeToken}">
          <button class="btn btn-primary" type="submit">Send a fresh verification link</button>
        </form>
        <a class="btn btn-secondary" href="${safeLoginUrl}">Go to Sign in</a>
      ` : isSuccess ? `
        <a class="btn btn-primary" href="${safeLoginUrl}">Continue to fynd.money Web</a>
        <a class="btn btn-secondary" href="${safeMobileUrl}">Open fynd.money Mobile App</a>
      ` : `
        <a class="btn btn-primary" href="${safeLoginUrl}">Go to Sign in</a>
      `}
    </div>
  </main>
</body>
</html>`;
};

export type InviteResultPageStatus = 'accepted' | 'already_accepted' | 'declined' | 'expired' | 'invalid';

export interface InviteResultPageOptions {
    status: InviteResultPageStatus;
    groupName?: string;
    webUrl: string;
    mobileAppUrl?: string;
}

export const renderInviteResultPage = (options: InviteResultPageOptions): string => {
    const safeWebUrl = safeHttpUrl(options.webUrl) || '/';
    const safeMobileUrl = escapeHtml(options.mobileAppUrl || 'fyndmoney://splits');
    const safeGroup = options.groupName ? escapeHtml(options.groupName) : 'this shared group';

    const copy = {
        accepted: {
            badge: 'Invitation accepted',
            badgeColor: '#34d399',
            badgeBg: 'rgba(16,185,129,0.14)',
            badgeBorder: 'rgba(16,185,129,0.35)',
            title: `Joined ${safeGroup}`,
            description: 'You are now an active member. Open fynd.money to review shared expenses and add your share to your books.',
        },
        already_accepted: {
            badge: 'Already joined',
            badgeColor: '#34d399',
            badgeBg: 'rgba(16,185,129,0.14)',
            badgeBorder: 'rgba(16,185,129,0.35)',
            title: `Already in ${safeGroup}`,
            description: 'You previously accepted this shared group invitation. Open fynd.money anytime to view balances.',
        },
        declined: {
            badge: 'Invitation declined',
            badgeColor: '#94a3b8',
            badgeBg: 'rgba(148,163,184,0.14)',
            badgeBorder: 'rgba(148,163,184,0.3)',
            title: `Declined ${safeGroup}`,
            description: 'You declined this shared group invitation. Nothing was added to your books.',
        },
        expired: {
            badge: 'Link expired',
            badgeColor: '#fbbf24',
            badgeBg: 'rgba(245,158,11,0.14)',
            badgeBorder: 'rgba(245,158,11,0.35)',
            title: 'Invitation link expired',
            description: 'Invitation links expire after 7 days. Sign in to fynd.money to view pending invitations directly or ask the owner to resend.',
        },
        invalid: {
            badge: 'Invalid invitation',
            badgeColor: '#f87171',
            badgeBg: 'rgba(239,68,68,0.14)',
            badgeBorder: 'rgba(239,68,68,0.35)',
            title: 'Invitation unavailable',
            description: 'This invitation link is invalid or was cancelled by the group owner.',
        },
    }[options.status];

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${copy.title} · fynd.money</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center; padding:24px 16px; background:radial-gradient(circle at 50% 0%, rgba(16,185,129,0.12), transparent 55%), #070a09; color:#f8fafc; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif; }
    .card { width:100%; max-width:440px; background:#0e1412; border:1px solid #1e2925; border-radius:18px; padding:34px 28px 28px; text-align:center; box-shadow:0 24px 60px rgba(0,0,0,0.45); }
    .brand { display:inline-flex; align-items:center; gap:8px; font-size:14px; font-weight:700; color:#e2e8f0; margin-bottom:24px; }
    .dot { width:10px; height:10px; border-radius:3px; background:#10b981; }
    .badge { display:inline-block; padding:4px 11px; border-radius:999px; font-size:10px; font-weight:700; letter-spacing:0.14em; text-transform:uppercase; color:${copy.badgeColor}; background:${copy.badgeBg}; border:1px solid ${copy.badgeBorder}; margin-bottom:14px; }
    h1 { margin:0 0 10px; font-size:22px; font-weight:700; color:#f8fafc; }
    p { margin:0 0 24px; font-size:14px; line-height:1.6; color:#94a3b8; }
    .actions { display:flex; flex-direction:column; gap:10px; }
    .btn { display:inline-flex; align-items:center; justify-content:center; width:100%; height:44px; border-radius:10px; font-size:14px; font-weight:600; text-decoration:none; border:1px solid transparent; }
    .btn-primary { background:#10b981; color:#052e16; }
    .btn-secondary { background:#141d1a; color:#e2e8f0; border-color:#24332d; }
  </style>
</head>
<body>
  <main class="card">
    <div class="brand">${EMAIL_MARK_SVG}fynd.money</div>
    <div class="badge">${copy.badge}</div>
    <h1>${copy.title}</h1>
    <p>${copy.description}</p>
    <div class="actions">
      <a href="${safeWebUrl}" class="btn btn-primary">Open fynd.money Web</a>
      <a href="${safeMobileUrl}" class="btn btn-secondary">Open fynd.money Mobile App</a>
    </div>
  </main>
</body>
</html>`;
};

export interface InviteConfirmPageOptions {
    action: 'accept' | 'decline';
    token: string;
    groupName?: string;
    webUrl: string;
}

export const renderInviteConfirmPage = (options: InviteConfirmPageOptions): string => {
    const safeWebUrl = safeHttpUrl(options.webUrl) || '/';
    const safeGroup = options.groupName ? escapeHtml(options.groupName) : 'this shared group';
    const safeToken = escapeHtml(options.token);
    const isAccept = options.action === 'accept';
    const title = isAccept ? `Join ${safeGroup}?` : `Decline invite to ${safeGroup}?`;
    const badge = isAccept ? 'Shared group invite' : 'Decline invitation';
    const description = isAccept
        ? 'Confirm below to join this shared split group in fynd.money.'
        : 'Confirm below if you want to decline this shared group invitation.';
    const buttonText = isAccept ? `Confirm & Join ${safeGroup}` : `Confirm Decline`;

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title} · fynd.money</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center; padding:24px 16px; background:radial-gradient(circle at 50% 0%, rgba(16,185,129,0.12), transparent 55%), #070a09; color:#f8fafc; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif; }
    .card { width:100%; max-width:440px; background:#0e1412; border:1px solid #1e2925; border-radius:18px; padding:34px 28px 28px; text-align:center; box-shadow:0 24px 60px rgba(0,0,0,0.45); }
    .brand { display:inline-flex; align-items:center; gap:8px; font-size:14px; font-weight:700; color:#e2e8f0; margin-bottom:24px; }
    .badge { display:inline-block; padding:4px 11px; border-radius:999px; font-size:10px; font-weight:700; letter-spacing:0.14em; text-transform:uppercase; color:#34d399; background:rgba(16,185,129,0.14); border:1px solid rgba(16,185,129,0.35); margin-bottom:14px; }
    h1 { margin:0 0 10px; font-size:22px; font-weight:700; color:#f8fafc; }
    p { margin:0 0 24px; font-size:14px; line-height:1.6; color:#94a3b8; }
    .actions { display:flex; flex-direction:column; gap:10px; }
    .btn { display:inline-flex; align-items:center; justify-content:center; width:100%; height:44px; border-radius:10px; font-size:14px; font-weight:600; text-decoration:none; border:1px solid transparent; cursor:pointer; font-family:inherit; }
    .btn-primary { background:#10b981; color:#052e16; }
    .btn-secondary { background:#141d1a; color:#e2e8f0; border-color:#24332d; }
  </style>
</head>
<body>
  <main class="card">
    <div class="brand">${EMAIL_MARK_SVG}fynd.money</div>
    <div class="badge">${badge}</div>
    <h1>${title}</h1>
    <p>${description}</p>
    <div class="actions">
      <form method="POST" action="/api/splits/invites/respond-link">
        <input type="hidden" name="token" value="${safeToken}">
        <input type="hidden" name="action" value="${options.action}">
        <button type="submit" class="btn btn-primary">${buttonText}</button>
      </form>
      <a href="${safeWebUrl}" class="btn btn-secondary">Cancel and return to fynd.money</a>
    </div>
  </main>
</body>
</html>`;
};
