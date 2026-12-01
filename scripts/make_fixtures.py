# Generates small synthetic PDFs used by the tests. Text is invented for testing only.
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.pagesizes import A4
from PIL import Image, ImageDraw, ImageFont
import io, os

out = os.path.join(os.path.dirname(__file__), "..", "tests", "fixtures")
os.makedirs(out, exist_ok=True)
pdfmetrics.registerFont(TTFont("DJ", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"))
M = "−"

page1 = [
 "Results",
 f"In April 2020 the decrease represented a {M}22% (95% CI: {M}24 to {M}19) decline nationally",
 "relative to the counterfactual, and notifications among children were less immediately",
 "impacted than among adults. Routine data were aggregated monthly and checked by a",
 "monitoring and evaluation team before final national-level aggrega-",
 "tion. We did not find evidence of a difference by sex in any period of the study.",
 "The trend in monthly national notifications remained steady after the response began,",
 "and the trend was similar across all of the ten provinces that were included in this analysis.",
 "The authors concluded that a coordinated public health response was feasible and was",
]
page2 = [
 "associated with a return of notifications to pre-pandemic levels in the following months.",
 "Limitations were discussed. The design cannot show whether the rise was caused only by the",
 "response activities, because other secular trends may also have contributed to the change.",
 "Sex-disaggregated monthly data were not available for the interrupted time series analysis.",
]

c = canvas.Canvas(os.path.join(out, "fixture.pdf"), pagesize=A4)
for lines in (page1, page2):
    c.setFont("DJ", 11)
    y = 780
    for ln in lines:
        c.drawString(50, y, ln)
        y -= 16
    c.showPage()

# page 3: image only (no text layer)
img = Image.new("RGB", (1240, 400), "white")
d = ImageDraw.Draw(img)
f = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 26)
y = 40
for ln in page2:
    d.text((40, y), ln, fill="black", font=f)
    y += 40
buf = io.BytesIO(); img.save(buf, "PNG"); buf.seek(0)
from reportlab.lib.utils import ImageReader
c.drawImage(ImageReader(buf), 40, 500, width=520, height=167)
c.showPage()
c.save()
print("fixture written")
