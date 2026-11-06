# Test PDFs drawn line by line (like real typesetting), so line breaks,
# hyphenation and columns are exactly where we put them.
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
W, H = letter
def paper(path):
    c = canvas.Canvas(path, pagesize=letter)
    paras = [
        ("h", "1. Introduction"),
        ("p", ["While information and communication technology is essential for many",
               "to thrive, six billion people still lack access to broadband, and two",
               "billion lack access to a mobile phone."]),
        ("p", ["Research work shows that conversational voice services in local lan-",
               "guages are a credible way of making services more acces-",
               "sible. Robust speech recognition systems need to be designed."]),
        ("p", ["Agriculture is the primary source of income for two billion people",
               "around the world, according to Zelezny-",
               "Green et al. Digital tools help farmers reach markets."]),
    ]
    for page in range(1, 5):
        c.setFont("Helvetica", 9); c.drawString(72, H - 40, "Speech Resources for Senegal - Draft")
        c.drawCentredString(W / 2, 30, str(page))
        y = H - 90
        for kind, body in paras:
            if kind == "h":
                c.setFont("Helvetica-Bold", 15); c.drawString(72, y, f"{body} (part {page})"); y -= 26
            else:
                c.setFont("Helvetica", 11)
                for line in body:
                    c.drawString(72, y, line); y -= 14
                y -= 12
        c.showPage()
    c.save()
def two_col(path):
    c = canvas.Canvas(path, pagesize=letter)
    c.setFont("Helvetica-Bold", 16); c.drawCentredString(W / 2, H - 60, "A Two Column Article About Wolof Speech")
    c.setFont("Helvetica", 10)
    left = ["Left column first sentence starts", "here and continues for a while.", "Second left sentence is short.",
            "Third left sentence ends the", "left column nicely."]
    right = ["Right column begins after the", "left one is finished reading.", "Another right column sentence.",
             "The right column ends with this", "final sentence here."]
    for k, line in enumerate(left):  c.drawString(60, H - 100 - 13 * k, line)
    for k, line in enumerate(right): c.drawString(W / 2 + 15, H - 100 - 13 * k, line)
    c.showPage(); c.save()
paper("paper.pdf"); two_col("twocol.pdf"); print("made")
