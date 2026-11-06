# IEEE-style page with a narrow gutter (12pt) and justified 10pt text: the
# gap between columns is barely wider than a loose word gap.
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
from reportlab.pdfbase.pdfmetrics import stringWidth
import sys
W, H = letter
mode = sys.argv[1]            # 'line' = one text run per line, 'word' = one run per word
c = canvas.Canvas(f"arxiv_{mode}.pdf", pagesize=letter)
c.setFont("Times-Roman", 24); c.drawCentredString(W/2, H-80, "Fine-Tuning Models: Optimizing Speed")
c.setFont("Times-Roman", 11); c.drawCentredString(W/2, H-112, "Ada Lovelace    Alan Turing")
colW, gut = 252, 12
LX = (W - 2*colW - gut) / 2; RX = LX + colW + gut
def justified(x, y, text, font, size, last=False):
    words = text.split(); nat = stringWidth(text, font, size)
    extra = 0 if last else (colW - nat) / (len(words) - 1)
    if mode == 'line':
        t = c.beginText(x, y); t.setFont(font, size); t.setWordSpace(extra); t.textLine(text); c.drawText(t)
    else:
        cx = x; sp = stringWidth(' ', font, size)
        for w in words:
            c.setFont(font, size); c.drawString(cx, y, w); cx += stringWidth(w, font, size) + sp + extra
left = [("Times-Bold", 9, f"Abstract line {i} talks about the models and their results in the left") for i in range(1, 16)] \
     + [("Times-Roman", 10, f"Intro line {i} keeps on going in the left column of the page") for i in range(1, 22)]
right = [("Times-Roman", 10, f"Prior work line {i} sits in the right column with more words") for i in range(1, 40)]
for x, lines in ((LX, left), (RX, right)):
    y = H - 150
    for k, (f, s, t) in enumerate(lines):
        justified(x, y, t, f, s); y -= s + 2
c.saveState(); c.setFont("Times-Roman", 20); c.translate(20, 190); c.rotate(90); c.drawString(0, 0, "arXiv:2502.19645v2 [cs.RO] 28 Apr 2025"); c.restoreState()
c.showPage(); c.save()
