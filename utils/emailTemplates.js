const { formatHollandCode, formatHollandAlignment } = require('./holland');

const BRAND = '#2E58A6';
const INK = '#111827';
const MUTED = '#6B7280';

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function button(href, label) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0;"><tr><td style="border-radius:12px;background:${BRAND};"><a href="${escapeHtml(href)}" style="display:inline-block;padding:14px 28px;font-family:Inter,Segoe UI,Arial,sans-serif;font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:12px;">${escapeHtml(label)}</a></td></tr></table>`;
}

function layout({ title, preheader, bodyHtml }) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:#F3F4F6;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader || '')}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3F4F6;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;box-shadow:0 1px 2px rgba(16,24,40,0.06);overflow:hidden;font-family:Inter,Segoe UI,Arial,sans-serif;color:${INK};">
<tr><td style="background:${BRAND};padding:20px 28px;color:#ffffff;font-size:18px;font-weight:700;">Competency Mapping</td></tr>
<tr><td style="padding:28px;">
${bodyHtml}
</td></tr>
<tr><td style="padding:18px 28px;border-top:1px solid #E5E7EB;color:${MUTED};font-size:12px;line-height:1.6;">You are receiving this email because of activity on Competency Mapping. If this wasn't you, you can safely ignore this message.</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

function passwordSetEmail({ firstName, link }) {
  const heading = `<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:${INK};">Set your password</h1>`;
  const body = `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:${INK};">Hi ${escapeHtml(firstName || 'there')},</p>
<p style="margin:0 0 8px;font-size:16px;line-height:1.6;color:${INK};">Welcome to Competency Mapping. Set a password to sign in later and view your past test reports.</p>
${button(link, 'Set your password')}
<p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:${MUTED};">This link expires in 24 hours and can be used once.</p>
<p style="margin:0;font-size:14px;line-height:1.6;color:${MUTED};">If you didn't sign up, you can ignore this email.</p>`;
  const text = `Hi ${firstName || 'there'},

Set a password for Competency Mapping to sign in later and view your past test reports:
${link}

This link expires in 24 hours and can be used once.
If you didn't sign up, you can ignore this email.`;
  return { html: layout({ title: 'Set your password', preheader: 'Set a password to sign in later', bodyHtml: heading + body }), text };
}

function loginLinkEmail({ firstName, link }) {
  const heading = `<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:${INK};">Log in to Competency Mapping</h1>`;
  const body = `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:${INK};">Hi ${escapeHtml(firstName || 'there')},</p>
<p style="margin:0 0 8px;font-size:16px;line-height:1.6;color:${INK};">Use the button below to log in. You can also set a new password from your account.</p>
${button(link, 'Log in to CMP')}
<p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:${MUTED};">This link expires in 24 hours and can be used once.</p>
<p style="margin:0;font-size:14px;line-height:1.6;color:${MUTED};">If you didn't request this, you can ignore this email.</p>`;
  const text = `Hi ${firstName || 'there'},

Log in to Competency Mapping:
${link}

This link expires in 24 hours and can be used once.
If you didn't request this, you can ignore this email.`;
  return { html: layout({ title: 'Log in to CMP', preheader: 'Your login link', bodyHtml: heading + body }), text };
}

function forgotPasswordEmail({ firstName, link }) {
  return passwordSetEmail({ firstName, link });
}

function reportEmail({ firstName, testName, scoreLine, link, report }) {
  const ai = report && report.aiStatus === 'completed' && report.aiAnalysis ? report.aiAnalysis : null;
  const aiHtml = ai
    ? `<div style="margin:20px 0;padding:18px;border-radius:10px;background:#F7F9FC;border:1px solid #E5E7EB;">
<p style="margin:0 0 6px;font-size:12px;line-height:1.5;letter-spacing:0.04em;text-transform:uppercase;color:${MUTED};">AI career insight${report.hollandCode ? ` · Holland Code ${escapeHtml(formatHollandCode(report.hollandCode))}` : ''}</p>
<p style="margin:0 0 8px;font-size:18px;line-height:1.4;font-weight:700;color:${BRAND};">${escapeHtml(ai.archetypeTitle)}</p>
<p style="margin:0 0 10px;font-size:15px;line-height:1.6;color:${INK};">${escapeHtml(ai.executiveSummary)}</p>
${ai.profileShapeNote ? `<p style="margin:0 0 10px;font-size:14px;line-height:1.6;color:${MUTED};">${escapeHtml(ai.profileShapeNote)}</p>` : ''}
${(ai.careerMatches || []).slice(0, 3).map((item) => `<p style="margin:0 0 6px;font-size:14px;line-height:1.6;color:${INK};"><strong>${escapeHtml(item.role)}</strong> · ${escapeHtml(item.industry)} (${escapeHtml(formatHollandAlignment(item.hollandAlignment))})<br/>${escapeHtml(item.whyItFits)}</p>`).join('')}
${(ai.nextSteps || []).length ? `<p style="margin:12px 0 4px;font-size:13px;font-weight:700;color:${INK};">Next steps</p><ul style="margin:0 0 0 18px;padding:0;color:${MUTED};font-size:13px;line-height:1.6;">${ai.nextSteps.map((step) => `<li>${escapeHtml(step)}</li>`).join('')}</ul>` : ''}
</div>`
    : '';
  const aiText = ai
    ? `\nAI career insight (${ai.archetypeTitle}):\n${ai.executiveSummary}\n${ai.profileShapeNote ? `${ai.profileShapeNote}\n` : ''}${(ai.careerMatches || []).slice(0, 3).map((item) => `- ${item.role} (${item.industry}, ${formatHollandAlignment(item.hollandAlignment)}): ${item.whyItFits}`).join('\n')}\n`
    : '';
  const heading = `<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:${INK};">Your ${escapeHtml(testName)} report</h1>`;
  const body = `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:${INK};">Hi ${escapeHtml(firstName || 'there')},</p>
<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:${INK};">Thanks for completing <strong>${escapeHtml(testName)}</strong>. Here is your score summary:</p>
<p style="margin:0 0 16px;font-size:18px;line-height:1.6;color:${BRAND};font-weight:600;">${escapeHtml(scoreLine)}</p>
${aiHtml}
${button(link, 'View full report')}
<p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:${MUTED};">Your full report is attached as a PDF and is also available on your dashboard.</p>`;
  const text = `Hi ${firstName || 'there'},

Thanks for completing ${testName}.
${scoreLine}
${aiText}
View your full report: ${link}

Your full report is attached as a PDF and is also available on your dashboard.`;
  return { html: layout({ title: `Your ${testName} report`, preheader: scoreLine, bodyHtml: heading + body }), text };
}

module.exports = {
  passwordSetEmail,
  loginLinkEmail,
  forgotPasswordEmail,
  reportEmail,
};
