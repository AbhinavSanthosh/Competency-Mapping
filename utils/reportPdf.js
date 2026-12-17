const PDFDocument = require('pdfkit');

const BRAND = '#2E58A6';
const INK = '#111827';
const MUTED = '#6B7280';
const TRACK = '#E5E7EB';

const PAGE_MARGIN = 48;
const CONTENT_WIDTH = 595.28 - PAGE_MARGIN * 2;

function ensureSpace(doc, y, needed = 48) {
  if (y + needed > doc.page.height - PAGE_MARGIN - 30) {
    doc.addPage();
    return PAGE_MARGIN;
  }
  return y;
}

function drawHeader(doc, report) {
  doc.rect(0, 0, doc.page.width, 72).fill(BRAND);
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(18).text('Competency Mapping', PAGE_MARGIN, 26);
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(22).text(`${report.testName} report`, PAGE_MARGIN, 96);
  const subtitleParts = [
    report.user.name,
    new Date(report.date).toLocaleDateString(),
  ];
  if (report.hollandCode) subtitleParts.push(`Holland Code ${report.hollandCode}`);
  doc
    .font('Helvetica')
    .fontSize(11)
    .fillColor(MUTED)
    .text(subtitleParts.join(' · '), PAGE_MARGIN, 126);
}

function drawScore(doc, report, y) {
  doc.circle(PAGE_MARGIN + 46, y + 44, 40).lineWidth(8).strokeColor(TRACK).stroke();
  doc.circle(PAGE_MARGIN + 46, y + 44, 40).lineWidth(8).strokeColor(BRAND).stroke();
  doc
    .fillColor(INK)
    .font('Helvetica-Bold')
    .fontSize(20)
    .text(`${report.percent}%`, PAGE_MARGIN + 10, y + 28, {
      width: 72,
      align: 'center',
    });
  const scoreText = report.maxScore ? `${report.score}/${report.maxScore}` : String(report.score);
  doc
    .fillColor(MUTED)
    .font('Helvetica')
    .fontSize(9)
    .text(scoreText, PAGE_MARGIN + 4, y + 53, {
      width: 84,
      align: 'center',
    });

  doc
    .fillColor(INK)
    .font('Helvetica-Bold')
    .fontSize(13)
    .text('Summary', PAGE_MARGIN + 120, y + 6);
  doc
    .font('Helvetica')
    .fontSize(11)
    .fillColor(MUTED)
    .text(
      report.overallSummary || 'Your report is ready. See the section breakdown below.',
      PAGE_MARGIN + 120,
      y + 26,
      {
        width: doc.page.width - PAGE_MARGIN * 2 - 120,
        lineGap: 3,
      }
    );

  return y + 110;
}

function drawTraits(doc, report, startY) {
  let y = startY;
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(14).text('Section breakdown', PAGE_MARGIN, y);
  y += 24;

  const width = doc.page.width - PAGE_MARGIN * 2;
  const barWidth = width - 170;

  for (const trait of report.traits) {
    if (y > doc.page.height - 140) {
      doc.addPage();
      y = PAGE_MARGIN;
    }
    doc.fillColor(INK).font('Helvetica').fontSize(11).text(trait.trait, PAGE_MARGIN, y, { width: 130 });
    const hasPercent = trait.percent !== null && trait.percent !== undefined;
    if (hasPercent) {
      doc.fillColor(TRACK).roundedRect(PAGE_MARGIN + 140, y + 1, barWidth, 8, 4).fill();
      const filled = Math.max(0, (barWidth * trait.percent) / 100);
      if (filled > 0) {
        doc.fillColor(BRAND).roundedRect(PAGE_MARGIN + 140, y + 1, Math.max(3, filled), 8, 4).fill();
      }
    }
    const traitScore = trait.maxScore ? `${trait.score}/${trait.maxScore}` : String(trait.score);
    const traitLabel = hasPercent ? `${trait.percent}% (${traitScore})` : traitScore;
    doc
      .fillColor(MUTED)
      .fontSize(9)
      .text(traitLabel, PAGE_MARGIN + 140 + barWidth + 8, y - 1, {
        width: 90,
      });
    y += 26;
  }

  return y + 6;
}

function drawLists(doc, report, y) {
  if (y > doc.page.height - 160) {
    doc.addPage();
    y = PAGE_MARGIN;
  }

  doc.fillColor(INK).font('Helvetica-Bold').fontSize(13).text('Strengths', PAGE_MARGIN, y);
  doc
    .font('Helvetica')
    .fontSize(11)
    .fillColor(MUTED)
    .text(report.strengths.length ? report.strengths.join(', ') : 'Not enough data yet.', PAGE_MARGIN, y + 20, {
      width: doc.page.width - PAGE_MARGIN * 2,
    });

  y += 60;
  if (y > doc.page.height - 100) {
    doc.addPage();
    y = PAGE_MARGIN;
  }

  doc.fillColor(INK).font('Helvetica-Bold').fontSize(13).text('Areas to grow', PAGE_MARGIN, y);
  doc
    .font('Helvetica')
    .fontSize(11)
    .fillColor(MUTED)
    .text(report.weaknesses.length ? report.weaknesses.join(', ') : 'Nothing flagged yet.', PAGE_MARGIN, y + 20, {
      width: doc.page.width - PAGE_MARGIN * 2,
    });

  return y + 60;
}

function drawAiInsights(doc, report, startY) {
  const ai = report.aiStatus === 'completed' && report.aiAnalysis ? report.aiAnalysis : null;
  if (!ai && report.aiStatus !== 'pending' && report.aiStatus !== 'failed') {
    return startY;
  }

  let y = ensureSpace(doc, startY, 90);
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(14).text('AI career insights', PAGE_MARGIN, y);
  y += 24;

  if (!ai) {
    const message =
      report.aiStatus === 'pending'
        ? 'Your personalized career insights are still being generated. The score breakdown above is complete.'
        : 'Personalized career insights are unavailable right now. The score breakdown above is complete.';
    doc.fillColor(MUTED).font('Helvetica').fontSize(11).text(message, PAGE_MARGIN, y, {
      width: CONTENT_WIDTH,
      lineGap: 3,
    });
    return doc.y + 12;
  }

  if (ai.archetypeTitle) {
    y = ensureSpace(doc, y, 50);
    doc.fillColor(BRAND).font('Helvetica-Bold').fontSize(13).text(String(ai.archetypeTitle), PAGE_MARGIN, y, {
      width: CONTENT_WIDTH,
    });
    y = doc.y + 6;
  }
  if (ai.executiveSummary) {
    y = ensureSpace(doc, y, 50);
    doc.fillColor(INK).font('Helvetica').fontSize(11).text(String(ai.executiveSummary), PAGE_MARGIN, y, {
      width: CONTENT_WIDTH,
      lineGap: 3,
    });
    y = doc.y + 8;
  }
  if (ai.profileShapeNote) {
    y = ensureSpace(doc, y, 40);
    doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(10).text(String(ai.profileShapeNote), PAGE_MARGIN, y, {
      width: CONTENT_WIDTH,
      lineGap: 3,
    });
    y = doc.y + 12;
  }

  const insights = Array.isArray(ai.topTraitInsights) ? ai.topTraitInsights : [];
  if (insights.length) {
    y = ensureSpace(doc, y, 60);
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(12).text('Top trait insights', PAGE_MARGIN, y);
    y += 20;
    for (const item of insights) {
      y = ensureSpace(doc, y, 70);
      doc
        .fillColor(BRAND)
        .font('Helvetica-Bold')
        .fontSize(11)
        .text(`${item.trait} (${item.percent}%)`, PAGE_MARGIN, y);
      y = doc.y + 3;
      doc
        .fillColor(INK)
        .font('Helvetica')
        .fontSize(10)
        .text(String(item.strengthNarrative || ''), PAGE_MARGIN, y, {
          width: CONTENT_WIDTH,
          lineGap: 2,
        });
      y = doc.y + 3;
      doc
        .fillColor(MUTED)
        .font('Helvetica-Oblique')
        .fontSize(10)
        .text(`Ideal environment: ${item.idealWorkEnvironment || ''}`, PAGE_MARGIN, y, {
          width: CONTENT_WIDTH,
          lineGap: 2,
        });
      y = doc.y + 10;
    }
  }

  const growth = Array.isArray(ai.growthAndBlindSpots) ? ai.growthAndBlindSpots : [];
  if (growth.length) {
    y = ensureSpace(doc, y, 60);
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(12).text('Growth and blind spots', PAGE_MARGIN, y);
    y += 20;
    for (const item of growth) {
      y = ensureSpace(doc, y, 70);
      doc
        .fillColor(BRAND)
        .font('Helvetica-Bold')
        .fontSize(11)
        .text(String(item.trait || ''), PAGE_MARGIN, y);
      y = doc.y + 3;
      doc
        .fillColor(INK)
        .font('Helvetica')
        .fontSize(10)
        .text(String(item.blindSpot || ''), PAGE_MARGIN, y, {
          width: CONTENT_WIDTH,
          lineGap: 2,
        });
      y = doc.y + 3;
      doc
        .fillColor(MUTED)
        .font('Helvetica-Oblique')
        .fontSize(10)
        .text(`Try this: ${item.actionableAdvice || ''}`, PAGE_MARGIN, y, {
          width: CONTENT_WIDTH,
          lineGap: 2,
        });
      y = doc.y + 10;
    }
  }

  const matches = Array.isArray(ai.careerMatches) ? ai.careerMatches : [];
  if (matches.length) {
    y = ensureSpace(doc, y, 60);
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(12).text('Career matches', PAGE_MARGIN, y);
    y += 20;
    for (const item of matches) {
      y = ensureSpace(doc, y, 70);
      doc
        .fillColor(BRAND)
        .font('Helvetica-Bold')
        .fontSize(11)
        .text(`${item.role} · ${item.industry} (${item.hollandAlignment})`, PAGE_MARGIN, y, {
          width: CONTENT_WIDTH,
        });
      y = doc.y + 3;
      doc
        .fillColor(INK)
        .font('Helvetica')
        .fontSize(10)
        .text(String(item.whyItFits || ''), PAGE_MARGIN, y, {
          width: CONTENT_WIDTH,
          lineGap: 2,
        });
      y = doc.y + 10;
    }
  }

  const nextSteps = Array.isArray(ai.nextSteps) ? ai.nextSteps : [];
  if (nextSteps.length) {
    y = ensureSpace(doc, y, 60);
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(12).text('Next steps', PAGE_MARGIN, y);
    y += 20;
    for (const step of nextSteps) {
      y = ensureSpace(doc, y, 30);
      doc
        .fillColor(INK)
        .font('Helvetica')
        .fontSize(10)
        .text(`• ${step}`, PAGE_MARGIN, y, {
          width: CONTENT_WIDTH,
          lineGap: 2,
        });
      y = doc.y + 5;
    }
  }

  return y + 8;
}

function generateReportPdf(report) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: PAGE_MARGIN, info: { Title: `${report.testName} report` } });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    drawHeader(doc, report);
    let y = drawScore(doc, report, 150);
    y = drawTraits(doc, report, y + 10);
    y = drawLists(doc, report, y + 10);
    drawAiInsights(doc, report, y + 10);

    doc
      .fillColor(MUTED)
      .font('Helvetica')
      .fontSize(9)
      .text('Generated by Competency Mapping', PAGE_MARGIN, doc.page.height - 40);

    doc.end();
  });
}

module.exports = { generateReportPdf };
