from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
from reportlab.pdfbase.pdfmetrics import stringWidth
import random
random.seed(3)
W, H = letter
c = canvas.Canvas("single_word.pdf", pagesize=letter)
words = "the model reads each sentence aloud while the highlight follows along with every spoken word on the page".split()
y = H - 72
for i in range(45):
    line = [f"L{i+1}"] + [random.choice(words) for _ in range(14)]
    nat = stringWidth(' '.join(line), 'Times-Roman', 11); extra = (W - 144 - nat) / (len(line) - 1)
    x = 72
    for w in line:
        c.setFont('Times-Roman', 11); c.drawString(x, y, w); x += stringWidth(w + ' ', 'Times-Roman', 11) + extra
    y -= 14
c.showPage(); c.save()
