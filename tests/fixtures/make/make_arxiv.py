# Like the first page of an arXiv paper: centred title block, two columns,
# and the sideways arXiv stamp in the left margin.
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
W, H = letter
c = canvas.Canvas("arxiv.pdf", pagesize=letter)
c.setFont("Times-Roman", 24)
c.drawCentredString(W/2, H-80, "Fine-Tuning Models: Optimizing Speed")
c.setFont("Times-Bold", 11); c.drawCentredString(W/2, H-115, "Ada Lovelace    Alan Turing    Grace Hopper")
c.setFont("Courier", 11); c.drawCentredString(W/2, H-135, "https://example-project.github.io")
LX, RX, top = 54, 318, H-170
left = [("Times-Bold", 9, f"Abstract line {i} talks about the left column text here.") for i in range(1, 16)] \
     + [("Times-Roman", 10, "I. INTRODUCTION")] \
     + [("Times-Roman", 10, f"Intro line {i} continues in the left column below.") for i in range(1, 22)]
right = [("Times-Roman", 10, f"Prior work line {i} sits in the right column here.") for i in range(1, 40)]
for col_x, lines in ((LX, left), (RX, right)):
    y = top
    for font, size, text in lines:
        c.setFont(font, size); c.drawString(col_x, y, text); y -= size + 2.5
c.saveState(); c.setFont("Times-Roman", 20); c.setFillGray(0.5)
c.translate(30, 190); c.rotate(90); c.drawString(0, 0, "arXiv:2502.19645v2 [cs.RO] 28 Apr 2025")
c.restoreState()
c.showPage(); c.save(); print("made arxiv.pdf")
