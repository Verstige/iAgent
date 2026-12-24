import type { TeamMember } from '../types';

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function downloadAgentPassportImage(
  user: TeamMember,
  options?: { agencyName?: string; agencyLogo?: string },
) {
  const W = 1200;
  const H = 700;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  // Deep obsidian black + dark blue/emerald ambient glow (mirrors dashboard Passport)
  ctx.fillStyle = '#05070a';
  ctx.fillRect(0, 0, W, H);

  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, '#0a1220');
  bgGrad.addColorStop(0.5, '#060a10');
  bgGrad.addColorStop(1, '#041410');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Ambient glow top-right (blue) & bottom-left (emerald)
  const blueGlow = ctx.createRadialGradient(W - 140, 80, 20, W - 140, 80, 420);
  blueGlow.addColorStop(0, 'rgba(10, 132, 255, 0.30)');
  blueGlow.addColorStop(1, 'rgba(10, 132, 255, 0)');
  ctx.fillStyle = blueGlow;
  ctx.fillRect(0, 0, W, H);

  const emeraldGlow = ctx.createRadialGradient(140, H - 60, 20, 140, H - 60, 380);
  emeraldGlow.addColorStop(0, 'rgba(16, 185, 129, 0.22)');
  emeraldGlow.addColorStop(1, 'rgba(16, 185, 129, 0)');
  ctx.fillStyle = emeraldGlow;
  ctx.fillRect(0, 0, W, H);

  // Glass Card Frame
  const pad = 44;
  roundRect(ctx, pad, pad, W - pad * 2, H - pad * 2, 42);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.stroke();

  // Top Bar: Logo + Agency Name + Verified Pill
  const agencyName = options?.agencyName || 'iAgent';
  const logoSrc = options?.agencyLogo || user.agencyLogo || '/brand/iagent-mark-v3.png';
  const logoImg = await loadImage(logoSrc);
  const topY = pad + 44;

  if (logoImg) {
    ctx.save();
    roundRect(ctx, pad + 48, topY - 8, 44, 44, 12);
    ctx.clip();
    ctx.drawImage(logoImg, pad + 48, topY - 8, 44, 44);
    ctx.restore();
  }

  ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
  ctx.font = '600 15px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('AGENT PASSPORT  ·  LICENSED PRODUCER ID', pad + 108, topY + 4);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 20px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(agencyName, pad + 108, topY + 28);

  // Verified Badge Pill (top-right)
  const badgeText = 'VERIFIED LICENSED PRODUCER';
  ctx.font = '700 14px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const badgeW = ctx.measureText(badgeText).width + 44;
  const badgeX = W - pad - 48 - badgeW;
  roundRect(ctx, badgeX, topY - 2, badgeW, 36, 18);
  ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.45)';
  ctx.lineWidth = 1.25;
  ctx.stroke();
  ctx.fillStyle = '#6ee7b7';
  ctx.fillText(badgeText, badgeX + 22, topY + 17);

  // Hairline divider under header
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad + 48, topY + 62);
  ctx.lineTo(W - pad - 48, topY + 62);
  ctx.stroke();

  // Avatar Photo Frame
  const photoX = pad + 48;
  const photoY = topY + 98;
  const photoW = 240;
  const photoH = 290;

  ctx.save();
  roundRect(ctx, photoX, photoY, photoW, photoH, 34);
  ctx.clip();
  const avatarImg = user.avatarData ? await loadImage(user.avatarData) : null;
  if (avatarImg) {
    // Cover-crop center
    const imgRatio = avatarImg.width / avatarImg.height;
    const boxRatio = photoW / photoH;
    let sx = 0;
    let sy = 0;
    let sw = avatarImg.width;
    let sh = avatarImg.height;
    if (imgRatio > boxRatio) {
      sw = avatarImg.height * boxRatio;
      sx = (avatarImg.width - sw) / 2;
    } else {
      sh = avatarImg.width / boxRatio;
      sy = (avatarImg.height - sh) / 2;
    }
    ctx.drawImage(avatarImg, sx, sy, sw, sh, photoX, photoY, photoW, photoH);
  } else {
    const phGrad = ctx.createLinearGradient(photoX, photoY, photoX + photoW, photoY + photoH);
    phGrad.addColorStop(0, 'rgba(10, 132, 255, 0.35)');
    phGrad.addColorStop(1, 'rgba(15, 23, 42, 0.85)');
    ctx.fillStyle = phGrad;
    ctx.fillRect(photoX, photoY, photoW, photoH);

    const initials = (user.name || 'AG')
      .trim()
      .split(/\s+/)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('')
      .slice(0, 2);
    ctx.fillStyle = '#60a5fa';
    ctx.font = '700 84px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(initials, photoX + photoW / 2, photoY + photoH / 2 + 4);
    ctx.textAlign = 'left';
  }
  ctx.restore();

  roundRect(ctx, photoX, photoY, photoW, photoH, 34);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.stroke();

  // Right-side Identity & Public Credentials (NO commission, NO AP/IP, NO invite code)
  const infoX = photoX + photoW + 56;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.font = '600 16px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('INSURANCE AGENT & PRODUCER', infoX, photoY + 26);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 54px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(user.name || 'Licensed Agent', infoX, photoY + 78);

  // Subtle role subtitle
  ctx.fillStyle = '#6ee7b7';
  ctx.font = '600 20px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(agencyName, infoX, photoY + 118);

  // Clean public credential grid (NPN + License State)
  const gridY = photoY + 166;
  const colGap = 240;

  ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
  ctx.font = '700 14px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('NATIONAL PRODUCER NUMBER (NPN)', infoX, gridY);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 32px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(user.npn || 'Pending', infoX, gridY + 34);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
  ctx.font = '700 14px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('LICENSE STATE', infoX + colGap + 110, gridY);
  ctx.fillStyle = '#60a5fa';
  ctx.font = '700 32px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(user.licenseState || 'US', infoX + colGap + 110, gridY + 34);

  // Public contact row (Phone / Email if available)
  const contactY = gridY + 96;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(infoX, contactY - 22);
  ctx.lineTo(W - pad - 48, contactY - 22);
  ctx.stroke();

  const contacts: string[] = [];
  if (user.phone) contacts.push(user.phone);
  if (user.email) contacts.push(user.email);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.font = '600 19px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(
    contacts.length ? contacts.join('   ·   ') : 'Contact directly for personalized coverage options',
    infoX,
    contactY + 12,
  );

  // Footer MRZ strip
  const mrzName = (user.name || 'AGENT').toUpperCase().replace(/[^A-Z ]/g, '').replace(/\s+/g, '<');
  const mrz = `P<USA${mrzName}<<<<NPN${user.npn || '00000000'}<<${user.licenseState || 'US'}<<VERIFIED`;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.font = '500 16px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(mrz.slice(0, 68), pad + 48, H - pad - 34);

  // Trigger PNG download
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not generate image');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug = (user.name || 'agent').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  a.href = url;
  a.download = `${slug || 'agent'}-passport-card.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
