const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');

const { formatHollandCode, formatHollandAlignment } = require('./holland');

const BRAND = '#2E58A6';
const NAVY = '#032B61';
const GOLD = '#C6902A';
const INK = '#111827';
const MUTED = '#5F6B7A';
const TRACK = '#E6ECF5';
const SURFACE = '#F7F9FC';
const BORDER = '#DDE5F0';
const WHITE = '#FFFFFF';
const PILL_BG = '#EEF4FF';
const GREEN = '#0F766E';
const GREEN_BG = '#F0FDFA';
const GREEN_BORDER = '#CCFBF1';
const AMBER = '#9A6700';
const AMBER_BG = '#FFF9EC';
const AMBER_BORDER = '#FDE8B5';

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const PAGE_MARGIN = 44;
const CONTENT_WIDTH = PAGE_WIDTH - PAGE_MARGIN * 2;
const CONTENT_BOTTOM = PAGE_HEIGHT - 76;
const CONTINUATION_TOP = 80;
const FOOTER_Y = PAGE_HEIGHT - 43;

const LOGO_PATH = path.join(__dirname, '..', 'assets', 'CAPS_logo.png');
const ICON_PATH = path.join(__dirname, '..', 'assets', 'CAPS_icon.png');
const HAS_LOGO = fs.existsSync(LOGO_PATH);
const HAS_ICON = fs.existsSync(ICON_PATH);

function textValue(value, fallback = '') {
  if (value == null) return fallback;
  const str = String(value).trim();
  return str || fallback;
}

function clampPercent(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.min(100, Math.max(0, Math.round(num)));
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function drawCard(doc, x, y, width, height, fillColor, strokeColor, radius = 12) {
  doc.save();
  doc.roundedRect(x, y, width, height, radius);
  if (fillColor && strokeColor) {
    doc.lineWidth(0.8).fillAndStroke(fillColor, strokeColor);
  } else if (fillColor) {
    doc.fill(fillColor);
  } else if (strokeColor) {
    doc.lineWidth(0.8).strokeColor(strokeColor).stroke();
  }
  doc.restore();
}

function drawAccentBar(doc, x, y, height, color) {
  doc.save();
  doc.roundedRect(x, y, 3.5, Math.max(4, height), 2).fill(color);
  doc.restore();
}

function drawFirstPageHero(doc) {
  doc.rect(0, 0, PAGE_WIDTH, 112).fill(NAVY);
  doc.rect(0, 112, PAGE_WIDTH, 3).fill(GOLD);

  const cardX = PAGE_MARGIN;
  const cardY = 24;
  const cardW = 204;
  const cardH = 64;
  drawCard(doc, cardX, cardY, cardW, cardH, WHITE, null, 10);

  if (HAS_LOGO) {
    doc.image(LOGO_PATH, cardX + 13, cardY + 9, {
      fit: [178, 46],
      align: 'center',
      valign: 'center',
    });
  } else {
    doc
      .fillColor(NAVY)
      .font('Helvetica-Bold')
      .fontSize(24)
      .text('CAPS', cardX, cardY + 19, { width: cardW, align: 'center' });
  }

  const rightX = cardX + cardW + 20;
  const rightW = PAGE_WIDTH - PAGE_MARGIN - rightX;
  doc
    .fillColor(GOLD)
    .font('Helvetica-Bold')
    .fontSize(7.8)
    .text('CAREER INSIGHT REPORT', rightX, 31, {
      width: rightW,
      characterSpacing: 1,
    });
  doc
    .fillColor(WHITE)
    .font('Helvetica-Bold')
    .fontSize(14)
    .text('CAPS Career Report', rightX, 47, { width: rightW, lineBreak: false });
  doc
    .fillColor('#C7D4EA')
    .font('Helvetica')
    .fontSize(9)
    .text('Centre for Academic & Professional Support', rightX, 69, {
      width: rightW,
      lineBreak: false,
      ellipsis: true,
    });
}

function drawRunningHeader(doc, report) {
  if (HAS_LOGO) {
    doc.image(LOGO_PATH, PAGE_MARGIN, 22, { fit: [118, 33], valign: 'center' });
  } else {
    doc
      .fillColor(NAVY)
      .font('Helvetica-Bold')
      .fontSize(13)
      .text('CAPS', PAGE_MARGIN, 29);
  }

  const rightX = PAGE_MARGIN + 134;
  const rightW = PAGE_WIDTH - PAGE_MARGIN - rightX;
  const title = `${textValue(report.testName, 'Assessment')} · Career report`;
  doc
    .fillColor(MUTED)
    .font('Helvetica')
    .fontSize(8.5)
    .text(title, rightX, 30, { width: rightW, align: 'right', lineBreak: false, ellipsis: true });

  doc
    .moveTo(PAGE_MARGIN, 64)
    .lineTo(PAGE_WIDTH - PAGE_MARGIN, 64)
    .lineWidth(0.7)
    .strokeColor(BORDER)
    .stroke();
}

function ensureSpace(doc, y, needed, report) {
  if (y + needed > CONTENT_BOTTOM) {
    doc.addPage();
    drawRunningHeader(doc, report);
    return CONTINUATION_TOP;
  }
  return y;
}

function drawReportMeta(doc, report, startY) {
  let y = startY;
  const testName = textValue(report.testName, 'Assessment');
  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(22)
    .text(`${testName} Report`, PAGE_MARGIN, y, { width: CONTENT_WIDTH, lineGap: 2 });
  y = doc.y + 4;

  const metaParts = [textValue(report.user && report.user.name), formatDate(report.date)].filter(Boolean);
  if (metaParts.length) {
    doc
      .fillColor(MUTED)
      .font('Helvetica')
      .fontSize(9.5)
      .text(metaParts.join('  ·  '), PAGE_MARGIN, y, { width: CONTENT_WIDTH });
    y = doc.y + 10;
  }

  if (report.hollandCode) {
    const label = `Holland Code: ${formatHollandCode(report.hollandCode)}`;
    let fontSize = 8.5;
    doc.font('Helvetica-Bold').fontSize(fontSize);
    let labelW = doc.widthOfString(label);
    if (labelW + 24 > CONTENT_WIDTH) {
      fontSize = 7.5;
      doc.fontSize(fontSize);
      labelW = doc.widthOfString(label);
    }
    const pillW = Math.min(CONTENT_WIDTH, labelW + 24);
    const pillH = 22;
    drawCard(doc, PAGE_MARGIN, y, pillW, pillH, PILL_BG, null, 11);
    doc
      .fillColor(BRAND)
      .font('Helvetica-Bold')
      .fontSize(fontSize)
      .text(label, PAGE_MARGIN + 12, y + 6.5, { lineBreak: false });
    y += pillH + 14;
  } else {
    y += 4;
  }

  return y;
}

function drawScoreCard(doc, report, startY) {
  const summary = textValue(
    report.overallSummary,
    'Your score breakdown is ready. Explore your strengths and next steps below.'
  );
  const ringRadius = 34;
  const textX = PAGE_MARGIN + 112;
  const textW = CONTENT_WIDTH - 112 - 20;

  doc.font('Helvetica').fontSize(10);
  const summaryH = doc.heightOfString(summary, { width: textW, lineGap: 3 });
  const cardH = Math.max(116, 20 + 17 + 6 + summaryH + 20);

  let y = ensureSpace(doc, startY, cardH, report);
  drawCard(doc, PAGE_MARGIN, y, CONTENT_WIDTH, cardH, SURFACE, BORDER, 14);

  const cx = PAGE_MARGIN + 62;
  const cy = y + cardH / 2;
  const hasPercent =
    report.percent !== null &&
    report.percent !== undefined &&
    Number.isFinite(Number(report.percent));
  const pct = hasPercent ? clampPercent(report.percent) : 0;
  doc.save().lineWidth(7).strokeColor(TRACK).circle(cx, cy, ringRadius).stroke().restore();
  if (hasPercent && pct > 0) {
    doc.save();
    doc
      .lineWidth(7)
      .strokeColor(BRAND)
      .lineCap('round')
      .arc(cx, cy, ringRadius, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * pct) / 100)
      .stroke();
    doc.restore();
  }

  const scoreText = report.maxScore
    ? `${Math.round(Number(report.score) || 0)} / ${Math.round(Number(report.maxScore) || 0)}`
    : String(Number(report.score) || 0);
  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(hasPercent ? 19 : 14)
    .text(hasPercent ? `${pct}%` : scoreText, cx - 44, cy - 16, { width: 88, align: 'center' });
  doc
    .fillColor(MUTED)
    .font('Helvetica')
    .fontSize(8)
    .text(`Score ${scoreText}`, cx - 46, cy + 9, { width: 92, align: 'center' });

  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(11.5)
    .text('Your result at a glance', textX, y + 20, { width: textW });
  doc
    .fillColor(INK)
    .font('Helvetica')
    .fontSize(10)
    .text(summary, textX, y + 43, { width: textW, lineGap: 3 });

  return y + cardH + 20;
}

function drawSectionHeader(doc, report, startY, title, eyebrow, keepWithHeight = 0) {
  let y = ensureSpace(doc, startY, (eyebrow ? 48 : 36) + keepWithHeight, report);
  if (eyebrow) {
    doc
      .fillColor(BRAND)
      .font('Helvetica-Bold')
      .fontSize(7.8)
      .text(eyebrow, PAGE_MARGIN, y, { width: CONTENT_WIDTH, characterSpacing: 0.9 });
    y = doc.y + 2;
  }
  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(14)
    .text(title, PAGE_MARGIN, y, { width: CONTENT_WIDTH });
  return doc.y + 10;
}

function drawSubheading(doc, report, startY, title, eyebrow, keepWithHeight = 0) {
  let y = ensureSpace(doc, startY, (eyebrow ? 40 : 30) + keepWithHeight, report);
  if (eyebrow) {
    doc
      .fillColor(BRAND)
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .text(eyebrow, PAGE_MARGIN, y, { width: CONTENT_WIDTH, characterSpacing: 0.8 });
    y = doc.y + 1;
  }
  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(12)
    .text(title, PAGE_MARGIN, y, { width: CONTENT_WIDTH });
  return doc.y + 8;
}

function drawTraitBreakdown(doc, report, startY) {
  const traits = Array.isArray(report.traits) ? report.traits : [];
  if (!traits.length) return startY;

  let y = drawSectionHeader(doc, report, startY, 'What your scores show', 'SECTION SNAPSHOT');
  for (const trait of traits) {
    y = ensureSpace(doc, y, 38, report);
    const hasPercent =
      trait.percent !== null &&
      trait.percent !== undefined &&
      Number.isFinite(Number(trait.percent));
    const pct = hasPercent ? clampPercent(trait.percent) : 0;
    const traitScore = trait.maxScore
      ? `${Math.round(Number(trait.score) || 0)} / ${Math.round(Number(trait.maxScore) || 0)}`
      : String(Math.round(Number(trait.score) || 0));
    doc
      .fillColor(INK)
      .font('Helvetica-Bold')
      .fontSize(10)
      .text(textValue(trait.trait, 'Score'), PAGE_MARGIN, y, {
        width: CONTENT_WIDTH - 60,
        lineBreak: false,
      });
    doc
      .fillColor(BRAND)
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .text(hasPercent ? `${pct}%` : traitScore, PAGE_MARGIN + CONTENT_WIDTH - 56, y, {
        width: 56,
        align: 'right',
        lineBreak: false,
      });

    const barY = y + 16;
    const barH = 7;
    if (hasPercent) {
      doc
        .save()
        .roundedRect(PAGE_MARGIN, barY, CONTENT_WIDTH, barH, 3.5)
        .fill(TRACK)
        .restore();
      if (pct > 0) {
        const filledW = Math.max(3.5, (CONTENT_WIDTH * pct) / 100);
        doc
          .save()
          .roundedRect(PAGE_MARGIN, barY, filledW, barH, Math.min(3.5, filledW / 2))
          .fill(BRAND)
          .restore();
      }
    }
    y = barY + barH + 12;
  }

  return y + 6;
}

function drawStrengthCards(doc, report, startY) {
  const strengths = Array.isArray(report.strengths) ? report.strengths.filter(Boolean) : [];
  const weaknesses = Array.isArray(report.weaknesses) ? report.weaknesses.filter(Boolean) : [];
  const gap = 14;
  const colW = (CONTENT_WIDTH - gap) / 2;
  const innerW = colW - 32;
  const strengthText = strengths.length ? strengths.join('  ·  ') : 'Not enough data yet.';
  const weaknessText = weaknesses.length ? weaknesses.join('  ·  ') : 'Nothing flagged yet.';

  doc.font('Helvetica').fontSize(10);
  const strengthTextH = doc.heightOfString(strengthText, { width: innerW, lineGap: 3 });
  const weaknessTextH = doc.heightOfString(weaknessText, { width: innerW, lineGap: 3 });
  const cardH = Math.max(66, 34 + Math.max(strengthTextH, weaknessTextH) + 16);

  let y = ensureSpace(doc, startY, cardH, report);
  const cards = [
    {
      x: PAGE_MARGIN,
      title: 'Top strengths',
      text: strengthText,
      fill: GREEN_BG,
      border: GREEN_BORDER,
      titleColor: GREEN,
    },
    {
      x: PAGE_MARGIN + colW + gap,
      title: 'Areas to grow',
      text: weaknessText,
      fill: AMBER_BG,
      border: AMBER_BORDER,
      titleColor: AMBER,
    },
  ];

  for (const card of cards) {
    drawCard(doc, card.x, y, colW, cardH, card.fill, card.border, 12);
    doc
      .fillColor(card.titleColor)
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .text(card.title.toUpperCase(), card.x + 16, y + 13, {
        width: innerW,
        characterSpacing: 0.7,
      });
    doc
      .fillColor(INK)
      .font('Helvetica')
      .fontSize(10)
      .text(card.text, card.x + 16, y + 31, { width: innerW, lineGap: 3 });
  }

  return y + cardH + 20;
}

function measureInsightCard(doc, ai) {
  const archetype = textValue(ai.archetypeTitle);
  const summary = textValue(ai.executiveSummary);
  const shapeNote = textValue(ai.profileShapeNote);
  const innerW = CONTENT_WIDTH - 40;
  const shapeBoxW = CONTENT_WIDTH - 32;
  const shapeTextW = shapeBoxW - 26;

  doc.font('Helvetica-Bold').fontSize(16);
  const titleH = archetype ? doc.heightOfString(archetype, { width: innerW, lineGap: 2 }) : 0;
  doc.font('Helvetica').fontSize(10.5);
  const summaryH = summary ? doc.heightOfString(summary, { width: innerW, lineGap: 3 }) : 0;
  doc.font('Helvetica-Oblique').fontSize(9.5);
  const shapeTextH = shapeNote
    ? doc.heightOfString(shapeNote, { width: shapeTextW, lineGap: 3 })
    : 0;
  const shapeBoxH = shapeNote ? shapeTextH + 18 : 0;
  return (
    18 +
    titleH +
    (summary ? 7 + summaryH : 0) +
    (shapeNote ? 10 + shapeBoxH : 0) +
    18
  );
}

function drawInsightCard(doc, report, startY, ai) {
  const archetype = textValue(ai.archetypeTitle);
  const summary = textValue(ai.executiveSummary);
  const shapeNote = textValue(ai.profileShapeNote);
  const innerX = PAGE_MARGIN + 20;
  const innerW = CONTENT_WIDTH - 40;
  const boxX = PAGE_MARGIN + 16;
  const boxW = CONTENT_WIDTH - 32;
  const shapeTextW = boxW - 26;
  const cardH = measureInsightCard(doc, ai);

  doc.font('Helvetica-Oblique').fontSize(9.5);
  const shapeTextH = shapeNote
    ? doc.heightOfString(shapeNote, { width: shapeTextW, lineGap: 3 })
    : 0;
  const shapeBoxH = shapeNote ? shapeTextH + 18 : 0;

  let y = ensureSpace(doc, startY, cardH, report);
  drawCard(doc, PAGE_MARGIN, y, CONTENT_WIDTH, cardH, WHITE, BORDER, 14);
  drawAccentBar(doc, PAGE_MARGIN + 1, y + 16, cardH - 32, GOLD);

  let cy = y + 18;
  if (archetype) {
    doc
      .fillColor(NAVY)
      .font('Helvetica-Bold')
      .fontSize(16)
      .text(archetype, innerX, cy, { width: innerW, lineGap: 2 });
    cy = doc.y + 7;
  }
  if (summary) {
    doc
      .fillColor(INK)
      .font('Helvetica')
      .fontSize(10.5)
      .text(summary, innerX, cy, { width: innerW, lineGap: 3 });
    cy = doc.y + (shapeNote ? 10 : 0);
  } else if (shapeNote) {
    cy += 10;
  }
  if (shapeNote) {
    drawCard(doc, boxX, cy, boxW, shapeBoxH, PILL_BG, null, 9);
    drawAccentBar(doc, boxX + 2, cy + 8, shapeBoxH - 16, BRAND);
    doc
      .fillColor(INK)
      .font('Helvetica-Oblique')
      .fontSize(9.5)
      .text(shapeNote, boxX + 15, cy + 9, { width: shapeTextW, lineGap: 3 });
  }

  return y + cardH + 18;
}

function measureTraitInsightCard(doc, item) {
  const narrative = textValue(item.strengthNarrative);
  const environment = textValue(item.idealWorkEnvironment);
  const innerW = CONTENT_WIDTH - 36;
  const envLine = environment ? `Where you'll thrive: ${environment}` : '';

  doc.font('Helvetica').fontSize(10);
  const narrativeH = narrative ? doc.heightOfString(narrative, { width: innerW, lineGap: 3 }) : 0;
  doc.font('Helvetica-Oblique').fontSize(9.3);
  const envH = envLine ? doc.heightOfString(envLine, { width: innerW, lineGap: 2.5 }) : 0;
  return 14 + 15 + (narrative ? 5 + narrativeH : 0) + (envLine ? 8 + envH : 0) + 14;
}

function drawTraitInsights(doc, report, startY, insights) {
  const firstCardH = insights.length ? measureTraitInsightCard(doc, insights[0]) : 0;
  let y = drawSubheading(
    doc,
    report,
    startY,
    'Your top traits in action',
    'TOP TRAIT INSIGHTS',
    firstCardH
  );
  const innerX = PAGE_MARGIN + 18;
  const innerW = CONTENT_WIDTH - 36;

  for (const item of insights) {
    const trait = textValue(item.trait, 'Strength');
    const narrative = textValue(item.strengthNarrative);
    const environment = textValue(item.idealWorkEnvironment);
    const envLine = environment ? `Where you'll thrive: ${environment}` : '';
    const rawPercent = Number(item.percent);
    const percent = Number.isFinite(rawPercent) ? Math.round(rawPercent) : null;
    const cardH = measureTraitInsightCard(doc, item);

    y = ensureSpace(doc, y, cardH, report);
    drawCard(doc, PAGE_MARGIN, y, CONTENT_WIDTH, cardH, SURFACE, BORDER, 12);
    drawAccentBar(doc, PAGE_MARGIN + 1, y + 12, cardH - 24, BRAND);

    doc
      .fillColor(NAVY)
      .font('Helvetica-Bold')
      .fontSize(11.5)
      .text(trait, innerX, y + 14, { width: innerW - 55, lineBreak: false });
    if (percent !== null) {
      doc
        .fillColor(BRAND)
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .text(`${percent}%`, innerX + innerW - 50, y + 15, {
          width: 50,
          align: 'right',
          lineBreak: false,
        });
    }

    let cy = y + 34;
    if (narrative) {
      doc
        .fillColor(INK)
        .font('Helvetica')
        .fontSize(10)
        .text(narrative, innerX, cy, { width: innerW, lineGap: 3 });
      cy = doc.y + 8;
    }
    if (envLine) {
      doc
        .fillColor(MUTED)
        .font('Helvetica-Oblique')
        .fontSize(9.3)
        .text(envLine, innerX, cy, { width: innerW, lineGap: 2.5 });
    }

    y += cardH + 10;
  }

  return y + 6;
}

function measureGrowthCard(doc, item) {
  const blindSpot = textValue(item.blindSpot);
  const advice = textValue(item.actionableAdvice);
  const innerW = CONTENT_WIDTH - 36;
  const adviceLine = advice ? `Try this: ${advice}` : '';

  doc.font('Helvetica').fontSize(10);
  const blindSpotH = blindSpot ? doc.heightOfString(blindSpot, { width: innerW, lineGap: 3 }) : 0;
  doc.font('Helvetica-Oblique').fontSize(9.5);
  const adviceH = adviceLine ? doc.heightOfString(adviceLine, { width: innerW, lineGap: 2.8 }) : 0;
  return 14 + 15 + (blindSpot ? 5 + blindSpotH : 0) + (adviceLine ? 8 + adviceH : 0) + 14;
}

function drawGrowthAndTips(doc, report, startY, growth) {
  const firstCardH = growth.length ? measureGrowthCard(doc, growth[0]) : 0;
  let y = drawSubheading(
    doc,
    report,
    startY,
    'Watch-Outs & Tips',
    'GROWTH & SELF-AWARENESS',
    firstCardH
  );
  const innerX = PAGE_MARGIN + 18;
  const innerW = CONTENT_WIDTH - 36;

  for (const item of growth) {
    const trait = textValue(item.trait, 'Watch-out');
    const blindSpot = textValue(item.blindSpot);
    const advice = textValue(item.actionableAdvice);
    const adviceLine = advice ? `Try this: ${advice}` : '';
    const cardH = measureGrowthCard(doc, item);

    y = ensureSpace(doc, y, cardH, report);
    drawCard(doc, PAGE_MARGIN, y, CONTENT_WIDTH, cardH, WHITE, BORDER, 12);
    drawAccentBar(doc, PAGE_MARGIN + 1, y + 12, cardH - 24, GOLD);

    doc
      .fillColor(NAVY)
      .font('Helvetica-Bold')
      .fontSize(11)
      .text(trait, innerX, y + 14, { width: innerW });

    let cy = y + 34;
    if (blindSpot) {
      doc
        .fillColor(INK)
        .font('Helvetica')
        .fontSize(10)
        .text(blindSpot, innerX, cy, { width: innerW, lineGap: 3 });
      cy = doc.y + 8;
    }
    if (adviceLine) {
      doc
        .fillColor(AMBER)
        .font('Helvetica-Oblique')
        .fontSize(9.5)
        .text(adviceLine, innerX, cy, { width: innerW, lineGap: 2.8 });
    }

    y += cardH + 10;
  }

  return y + 6;
}

function measureCareerCard(doc, item) {
  const role = textValue(item.role, 'Role idea');
  const industry = textValue(item.industry);
  const alignment = formatHollandAlignment(item.hollandAlignment);
  const whyItFits = textValue(item.whyItFits);
  const meta = [industry, alignment].filter(Boolean).join('  ·  ');
  const innerW = CONTENT_WIDTH - 36;

  doc.font('Helvetica-Bold').fontSize(11.5);
  const roleH = doc.heightOfString(role, { width: innerW, lineGap: 2 });
  doc.font('Helvetica-Bold').fontSize(8.5);
  const metaH = meta ? doc.heightOfString(meta, { width: innerW, lineGap: 2 }) : 0;
  doc.font('Helvetica').fontSize(10);
  const whyH = whyItFits ? doc.heightOfString(whyItFits, { width: innerW, lineGap: 3 }) : 0;
  return 14 + roleH + (meta ? 4 + metaH : 0) + (whyItFits ? 6 + whyH : 0) + 14;
}

function drawCareerMatches(doc, report, startY, matches) {
  const firstCardH = matches.length ? measureCareerCard(doc, matches[0]) : 0;
  let y = drawSubheading(
    doc,
    report,
    startY,
    'Career ideas that fit you',
    'CAREER MATCHES',
    firstCardH
  );
  const innerX = PAGE_MARGIN + 18;
  const innerW = CONTENT_WIDTH - 36;

  for (const item of matches) {
    const role = textValue(item.role, 'Role idea');
    const industry = textValue(item.industry);
    const alignment = formatHollandAlignment(item.hollandAlignment);
    const whyItFits = textValue(item.whyItFits);
    const meta = [industry, alignment].filter(Boolean).join('  ·  ');
    const cardH = measureCareerCard(doc, item);

    y = ensureSpace(doc, y, cardH, report);
    drawCard(doc, PAGE_MARGIN, y, CONTENT_WIDTH, cardH, SURFACE, BORDER, 12);
    drawAccentBar(doc, PAGE_MARGIN + 1, y + 12, cardH - 24, BRAND);

    let cy = y + 14;
    doc
      .fillColor(NAVY)
      .font('Helvetica-Bold')
      .fontSize(11.5)
      .text(role, innerX, cy, { width: innerW, lineGap: 2 });
    cy = doc.y;
    if (meta) {
      doc
        .fillColor(BRAND)
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text(meta, innerX, cy + 4, { width: innerW, lineGap: 2 });
      cy = doc.y;
    }
    if (whyItFits) {
      doc
        .fillColor(INK)
        .font('Helvetica')
        .fontSize(10)
        .text(whyItFits, innerX, cy + 6, { width: innerW, lineGap: 3 });
    }

    y += cardH + 10;
  }

  return y + 6;
}

function drawNextSteps(doc, report, startY, steps) {
  const textX = PAGE_MARGIN + 27;
  const textW = CONTENT_WIDTH - 27;
  const firstStep = textValue(steps[0]);
  let firstStepH = 0;
  if (firstStep) {
    doc.font('Helvetica').fontSize(10);
    firstStepH = Math.max(20, doc.heightOfString(firstStep, { width: textW, lineGap: 3 }) + 4) + 4;
  }
  let y = drawSubheading(
    doc,
    report,
    startY,
    'Small steps to try next',
    'NEXT STEPS',
    firstStepH
  );

  steps.forEach((rawStep, index) => {
    const step = textValue(rawStep);
    if (!step) return;
    doc.font('Helvetica').fontSize(10);
    const stepH = doc.heightOfString(step, { width: textW, lineGap: 3 });
    const rowH = Math.max(20, stepH + 4);
    y = ensureSpace(doc, y, rowH + 4, report);

    doc.save().circle(PAGE_MARGIN + 9, y + 7, 8.5).fill(PILL_BG).restore();
    doc
      .fillColor(BRAND)
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .text(String(index + 1), PAGE_MARGIN, y + 2.5, {
        width: 18,
        align: 'center',
        lineBreak: false,
      });
    doc
      .fillColor(INK)
      .font('Helvetica')
      .fontSize(10)
      .text(step, textX, y, { width: textW, lineGap: 3 });
    y = Math.max(doc.y, y + rowH) + 5;
  });

  return y + 4;
}

function drawAiInsights(doc, report, startY) {
  const ai = report.aiStatus === 'completed' && report.aiAnalysis ? report.aiAnalysis : null;
  if (!ai && report.aiStatus !== 'pending' && report.aiStatus !== 'failed') {
    return startY;
  }

  const cardH = ai ? measureInsightCard(doc, ai) : 58;
  let y = drawSectionHeader(
    doc,
    report,
    startY,
    'Your career insight',
    'PERSONALIZED CAREER COACHING',
    cardH
  );

  if (!ai) {
    const message =
      report.aiStatus === 'pending'
        ? 'Your personalized career insights are still being prepared. Your score breakdown above is complete.'
        : 'Personalized career insights are unavailable right now. Your score breakdown above is complete.';
    y = ensureSpace(doc, y, cardH, report);
    drawCard(doc, PAGE_MARGIN, y, CONTENT_WIDTH, cardH, SURFACE, BORDER, 12);
    doc
      .fillColor(MUTED)
      .font('Helvetica')
      .fontSize(10)
      .text(message, PAGE_MARGIN + 18, y + 17, { width: CONTENT_WIDTH - 36, lineGap: 3 });
    return y + cardH + 14;
  }

  y = drawInsightCard(doc, report, y, ai);

  const insights = Array.isArray(ai.topTraitInsights)
    ? ai.topTraitInsights.filter(Boolean)
    : [];
  if (insights.length) {
    y = drawTraitInsights(doc, report, y, insights);
  }

  const growth = Array.isArray(ai.growthAndBlindSpots)
    ? ai.growthAndBlindSpots.filter(Boolean)
    : [];
  if (growth.length) {
    y = drawGrowthAndTips(doc, report, y, growth);
  }

  const matches = Array.isArray(ai.careerMatches) ? ai.careerMatches.filter(Boolean) : [];
  if (matches.length) {
    y = drawCareerMatches(doc, report, y, matches);
  }

  const steps = Array.isArray(ai.nextSteps) ? ai.nextSteps : [];
  if (steps.length) {
    y = drawNextSteps(doc, report, y, steps);
  }

  return y;
}

function drawFooters(doc) {
  if (!doc.bufferedPageRange) return;
  const range = doc.bufferedPageRange();
  const total = range.count;
  for (let index = 0; index < total; index += 1) {
    doc.switchToPage(range.start + index);
    const pageY = FOOTER_Y;

    doc
      .moveTo(PAGE_MARGIN, pageY - 10)
      .lineTo(PAGE_WIDTH - PAGE_MARGIN, pageY - 10)
      .lineWidth(0.6)
      .strokeColor(BORDER)
      .stroke();

    if (HAS_ICON) {
      doc.image(ICON_PATH, PAGE_MARGIN, pageY - 1, { width: 15, height: 15 });
      doc
        .fillColor(MUTED)
        .font('Helvetica')
        .fontSize(7.4)
        .text('CAPS · Career Insight Report', PAGE_MARGIN + 21, pageY + 3, {
          lineBreak: false,
        });
    } else {
      doc
        .fillColor(MUTED)
        .font('Helvetica')
        .fontSize(7.4)
        .text('CAPS · Career Insight Report', PAGE_MARGIN, pageY + 3, { lineBreak: false });
    }

    doc
      .fillColor(MUTED)
      .font('Helvetica')
      .fontSize(7.4)
      .text(`Page ${index + 1} of ${total}`, PAGE_WIDTH - PAGE_MARGIN - 90, pageY + 3, {
        width: 90,
        align: 'right',
        lineBreak: false,
      });
  }
}

function generateReportPdf(report) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: {
        top: PAGE_MARGIN,
        bottom: 28,
        left: PAGE_MARGIN,
        right: PAGE_MARGIN,
      },
      bufferPages: true,
      info: {
        Title: `${textValue(report && report.testName, 'Assessment')} Report`,
        Author: 'CAPS',
      },
    });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    try {
      drawFirstPageHero(doc);
      let y = 132;
      y = drawReportMeta(doc, report, y);
      y = drawScoreCard(doc, report, y);
      y = drawTraitBreakdown(doc, report, y);
      y = drawStrengthCards(doc, report, y);
      y = drawAiInsights(doc, report, y);
      drawFooters(doc);
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

module.exports = { generateReportPdf };
