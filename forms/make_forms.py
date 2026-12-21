"""Printable backup forms for the Wetlands Monitoring, Evaluation and Learning project.
Every field matches the dashboard's Add data forms, so paper records can be typed in later."""
from reportlab.lib.pagesizes import A4, landscape
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor, white, black
from reportlab.platypus import Paragraph, Frame
from reportlab.lib.styles import ParagraphStyle

BROWN = HexColor('#5a3e2b'); LIME = HexColor('#c3d75e'); GREY = HexColor('#6b6157'); LINE = HexColor('#9a9088'); PALE = HexColor('#f4f1ea')
LOGO = __import__('os').path.join(__import__('os').path.dirname(__file__), 'logo.png')
DISTRICTS = ['Berea', 'Leribe', 'Mokhotlong', 'Thaba-Tseka']
body = ParagraphStyle('b', fontName='Helvetica', fontSize=9.5, leading=12.5, textColor=black)
small = ParagraphStyle('s', parent=body, fontSize=8.5, leading=11)


def header(c, W, H, code, title, subtitle, sheet=True):
    c.setFillColor(BROWN); c.rect(0, H - 62, W, 62, stroke=0, fill=1)
    c.setFillColor(LIME); c.rect(0, H - 66, W, 4, stroke=0, fill=1)
    c.setFillColor(white); c.circle(44, H - 31, 23, stroke=0, fill=1)
    c.drawImage(LOGO, 24, H - 51, 40, 40, mask='auto')
    c.setFillColor(white); c.setFont('Helvetica-Bold', 15); c.drawString(78, H - 28, title)
    c.setFont('Helvetica', 8.5)
    f = Frame(78, H - 60, W - 78 - 70, 24, leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)
    f.addFromList([Paragraph(subtitle, ParagraphStyle('h', fontName='Helvetica', fontSize=8.5, leading=10, textColor=white))], c)
    c.setFont('Helvetica-Bold', 11); c.drawRightString(W - 24, H - 28, code)
    if sheet:
        c.setFillColor(black); c.setFont('Helvetica', 9)
        c.drawRightString(W - 24, H - 84, 'Sheet no. ________   of ________')


def footer(c, W, code):
    y = 40
    c.setStrokeColor(LINE); c.setLineWidth(0.6)
    c.rect(24, y - 6, W - 48, 30, stroke=1, fill=0)
    c.setFont('Helvetica-Bold', 8.5); c.setFillColor(black)
    c.drawString(32, y + 12, 'OFFICE USE')
    c.setFont('Helvetica', 8.5)
    c.drawString(32, y, 'Typed into the dashboard by: ______________________   Date: ____________   Checked by coordinator: ______________________')
    c.setFillColor(GREY); c.setFont('Helvetica', 7.5)
    c.drawString(24, 22, f'Form {code} · Wetlands Monitoring, Evaluation and Learning · Plant One Tree (POT)')
    c.drawString(24, 13, 'Pen and block capitals. Do not erase: cross out once and write the right value next to it. Photograph each sheet every evening for your coordinator.')


def field(c, x, y, label, w, lw=None):
    c.setFont('Helvetica', 9); c.setFillColor(black); c.drawString(x, y, label)
    lw = lw if lw is not None else c.stringWidth(label, 'Helvetica', 9) + 4
    c.setStrokeColor(LINE); c.setLineWidth(0.6); c.line(x + lw, y - 2, x + w, y - 2)


def boxes(c, x, y, label, options, gap=14):
    c.setFont('Helvetica', 9); c.setFillColor(black); c.drawString(x, y, label)
    cx = x + c.stringWidth(label, 'Helvetica', 9) + 8
    for o in options:
        c.setStrokeColor(black); c.setLineWidth(0.7); c.rect(cx, y - 1.5, 9, 9, stroke=1, fill=0)
        c.drawString(cx + 13, y, o); cx += 13 + c.stringWidth(o, 'Helvetica', 9) + gap
    return cx


def table(c, x, ytop, cols, nrows, rowh=24, headh=30):
    """cols: list of (title, width). Returns bottom y."""
    W = sum(w for _, w in cols)
    c.setFillColor(PALE); c.rect(x, ytop - headh, W, headh, stroke=0, fill=1)
    c.setStrokeColor(black); c.setLineWidth(0.8); c.rect(x, ytop - headh - nrows * rowh, W, headh + nrows * rowh, stroke=1, fill=0)
    c.setLineWidth(0.5); c.setStrokeColor(LINE)
    cx = x
    for i, (t, w) in enumerate(cols):
        if i: c.line(cx, ytop, cx, ytop - headh - nrows * rowh)
        c.setFillColor(black); c.setFont('Helvetica-Bold', 7.8)
        lines = t.split('\n')
        for j, ln in enumerate(lines):
            c.drawCentredString(cx + w / 2, ytop - 11 - j * 9.5 + (len(lines) - 1) * 0, ln)
        cx += w
    for r in range(nrows + 1):
        y = ytop - headh - r * rowh
        c.line(x, y, x + W, y)
    return ytop - headh - nrows * rowh


def para(c, html, x, y, w, h, style=body):
    f = Frame(x, y, w, h, leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0, showBoundary=0)
    f.addFromList([Paragraph(html, style)], c)


def page_guide(c):
    W, H = A4
    header(c, W, H, 'GUIDE', 'How to record data in the field', 'Read before every field visit · keep with your forms', sheet=False)
    y = H - 92
    para(c, '<b>Two ways to record, same information.</b> Use the phone first: open <b>wetlands.plantonetree.eco</b> (sign in once while you have signal) or the KoboCollect app, and enter each reading on the spot. It works without internet and sends itself when you are back in signal. <b>Paper is the backup</b> for when a phone is flat, lost or not working: fill in these forms in exactly the same way, and your coordinator types them in the same evening.', 24, y - 52, W - 48, 52)
    y -= 66
    blocks = [
        ('1. Site visit (form F1)', 'Fill in once per site on the first visit: site name, district, village, GPS and the fixed photo points. Use the <b>site name exactly as written by your coordinator</b> on every other form, so records can be matched.'),
        ('2. Clarity tube (form F2)', 'Fill the tube with water from the wetland; no bubbles. Reader 1 looks down the end of the tube while a colleague slowly slides the magnet until the black disc <b>just disappears</b>. Write the cm mark. Reader 2 repeats it. If the two readings differ by <b>more than 10 cm</b>, measure both again. Guide: below 40 cm = very muddy; 40 to 59 cm = clearer but not safe to drink; 60 cm or more = clear.'),
        ('3. Velocity head rod (form F3)', 'At three points across the channel (left, middle, right): hold the rod with the <b>sharp edge</b> facing upstream and read the water depth. Turn the <b>flat face</b> to the flow and read the higher level. Head rise = second reading minus first. Also measure the channel width. The dashboard works out speed and flow; you only write the readings.'),
        ('4. Wetland scorecard (form F4)', 'Walk the whole wetland. Estimate by eye the % of ground with live plants and the % bare soil, count active gullies (fresh, raw erosion channels), and tick water presence and grazing pressure. Take the photo points from the same spot and direction every visit.'),
        ('5. Attendance (form F8)', 'Every training, orientation and meeting: everyone signs. Nobody under 18 is registered as a data collector. This register is used for allowances, so it must be complete and signed by the facilitator.'),
        ('Rules for good data', 'Pen, block capitals. Never erase: cross out once and write next to it. Write the date and site on every sheet. Do not leave readings blank: write "not measured" and why. Photograph each finished sheet the same evening and send it to your District Field Coordinator, then hand in the paper at the end of the trip. Never photograph children without a guardian\'s consent.'),
    ]
    for t, d in blocks:
        c.setFillColor(LIME); c.rect(24, y - 4, 5, 14, stroke=0, fill=1)
        c.setFillColor(BROWN); c.setFont('Helvetica-Bold', 11); c.drawString(36, y, t)
        para(c, d, 36, y - 66, W - 60, 60)
        y -= 86
    c.setFillColor(GREY); c.setFont('Helvetica', 8)
    c.drawString(24, 20, 'Forms in this pack: GUIDE, F1 Site visit, F2 Clarity tube, F3 Velocity head rod, F4 Wetland scorecard, F8 Attendance, F10 Mentoring log.')


def common_top(c, W, H, y):
    field(c, 24, y, 'Data collector (name):', 300)
    field(c, 336, y, 'Phone:', 470)
    boxes(c, 490 if W > 600 else 24, y if W > 600 else y - 20, 'District:', DISTRICTS) if W > 600 else None


def page_site(c):
    W, H = A4
    header(c, W, H, 'F1', 'Site visit and site register', 'One sheet per wetland on the first visit; update if anything changes')
    y = H - 110
    field(c, 24, y, 'Site name:', 330); field(c, 345, y, 'Date (dd/mm/yyyy):', W - 24)
    y -= 26; boxes(c, 24, y, 'District:', DISTRICTS)
    y -= 26; field(c, 24, y, 'Village or area:', 330); field(c, 345, y, 'Community council:', W - 24)
    y -= 26; field(c, 24, y, 'Chief / local contact:', 330); field(c, 345, y, 'Phone:', W - 24)
    y -= 34
    c.setFont('Helvetica-Bold', 10); c.drawString(24, y, 'GPS (decimal degrees, from phone, standing in the middle of the wetland)')
    y -= 22; field(c, 24, y, 'Latitude (e.g. -29.15432):', 290); field(c, 310, y, 'Longitude (e.g. 27.78125):', W - 24)
    y -= 18; c.setFont('Helvetica', 8.5); c.setFillColor(GREY); c.drawString(24, y, 'Lesotho latitudes are about -28.6 to -30.7; longitudes about 27.0 to 29.5. Example: -29.15 and 27.78.'); c.setFillColor(black)
    y -= 24; field(c, 24, y, 'Accuracy shown by phone (m):', 260); field(c, 300, y, 'Altitude (m, if shown):', W - 24)
    y -= 34
    c.setFont('Helvetica-Bold', 10); c.drawString(24, y, 'Fixed photo points (use the same spot and direction on every visit)')
    y = table(c, 24, y - 8, [('Point', 40), ('Where you stand\n(landmark)', 170), ('Facing\n(N, NE, E ...)', 70), ('Photo taken\n(tick)', 70), ('Notes', W - 48 - 350)], 4, rowh=26)
    y -= 26
    c.setFont('Helvetica-Bold', 10); c.drawString(24, y, 'Team on this visit')
    y = table(c, 24, y - 8, [('Name', 200), ('Role', 130), ('Sex (F/M)', 60), ('Signature', W - 48 - 390)], 6, rowh=24)
    y -= 24
    c.setFont('Helvetica-Bold', 10); c.drawString(24, y, 'Notes (access, grazing arrangements, hazards):')
    c.setStrokeColor(LINE)
    for i in range(4): c.line(24, y - 22 - i * 20, W - 24, y - 22 - i * 20)
    footer(c, W, 'F1')


def page_clarity(c):
    W, H = landscape(A4)
    header(c, W, H, 'F2', 'Clarity tube readings', 'Two readers per sample. Readings in cm where the black disc just disappears. Re-measure if they differ by more than 10 cm.')
    y = H - 104
    field(c, 24, y, 'Data collector:', 300); boxes(c, 320, y, 'District:', DISTRICTS);
    y -= 8
    cols = [('Date\n(dd/mm)', 52), ('Site name', 130), ('Visit\nB / M / E', 52), ('Time', 44), ('Reader 1\nname', 105), ('Reading 1\n(cm)', 60), ('Reader 2\nname', 105), ('Reading 2\n(cm)', 60), ('Difference\n(cm)', 56), ('Weather\nS / C / R24 / R', 72), ('Notes', W - 48 - 736)]
    table(c, 24, y, cols, 12, rowh=28, headh=30)
    c.setFont('Helvetica', 8); c.setFillColor(GREY)
    c.drawString(24, 82, 'Visit: B = Baseline, M = Monitoring, E = Endline.   Weather: S = Sunny, C = Cloudy, R24 = Rain in last 24 hours, R = Raining now.   Guide: below 40 cm very muddy · 40 to 59 cm not safe to drink · 60 cm or more clear.')
    footer(c, W, 'F2')


def page_flow(c):
    W, H = A4
    header(c, W, H, 'F3', 'Velocity head rod (water flow)', 'Three points across the channel. Write readings only; the dashboard calculates speed and flow.')
    y = H - 110
    for n in range(2):
        c.setFillColor(LIME); c.rect(24, y - 4, 5, 14, stroke=0, fill=1); c.setFillColor(BROWN); c.setFont('Helvetica-Bold', 11)
        c.drawString(36, y, f'Measurement {n + 1}'); c.setFillColor(black)
        y -= 24; field(c, 24, y, 'Site name:', 300); field(c, 316, y, 'Date:', 430); field(c, 440, y, 'Time:', W - 24)
        y -= 24; boxes(c, 24, y, 'Visit:', ['Baseline', 'Monitoring', 'Endline']); field(c, 330, y, 'Channel width (m):', W - 24)
        y -= 10
        y = table(c, 24, y, [('Point', 80), ('A. Depth with sharp\nedge upstream (cm)', 120), ('B. Level with flat face\nto the flow (cm)', 120), ('Head rise\nB - A (cm)', 90), ('Notes', W - 48 - 410)], 3, rowh=28)
        for i, lab in enumerate(['Left', 'Middle', 'Right']):
            c.setFont('Helvetica', 9); c.drawString(32, y + (2 - i) * 28 + 10, lab)
        y -= 22; field(c, 24, y, 'Readers:', 330); field(c, 345, y, 'Notes:', W - 24)
        y -= 40
    para(c, '<b>How the dashboard uses this:</b> speed (m/s) = square root of (2 x 9.81 x head rise in metres). Flow (litres per second) = speed x channel width x average depth x 1000. If the water is too shallow to read (under 3 cm) or not flowing, write "no flow" and still record the depth.', 24, 70, W - 48, 50, small)
    footer(c, W, 'F3')


def page_score(c):
    W, H = A4
    header(c, W, H, 'F4', 'Wetland condition scorecard', 'Walk the whole wetland before you fill this in. One sheet per site per visit.')
    y = H - 110
    field(c, 24, y, 'Site name:', 300); field(c, 316, y, 'Date:', 440); field(c, 450, y, 'Time:', W - 24)
    y -= 26; boxes(c, 24, y, 'District:', DISTRICTS)
    y -= 26; boxes(c, 24, y, 'Visit:', ['Baseline', 'Monitoring', 'Endline']); field(c, 330, y, 'Data collector:', W - 24)
    y -= 34
    rows = [
        ('Vegetation cover', '% of the wetland covered by live plants', ['0-10', '11-25', '26-50', '51-75', '76-100'], 'Write your best estimate:  ______ %'),
        ('Bare ground', '% of bare soil or rock with no plants', ['0-10', '11-25', '26-50', '51-75', '76-100'], 'Write your best estimate:  ______ %'),
        ('Active gullies', 'Fresh erosion channels with raw, unvegetated sides', ['0', '1', '2', '3', '4', '5 or more'], 'Exact count:  ______'),
        ('Water presence', 'Most of the wetland is ...', ['Standing water', 'Saturated', 'Moist', 'Dry'], ''),
        ('Grazing pressure', 'Signs of livestock: dung, trampling, short grass', ['Low', 'Medium', 'High'], ''),
        ('Invasive plants', 'e.g. Sehalahala (Chrysocoma ciliata) spreading', ['No', 'Yes'], 'Which?  ______________________'),
    ]
    for t, hint, opts, extra in rows:
        c.setStrokeColor(LINE); c.setLineWidth(0.6); c.rect(24, y - 44, W - 48, 54, stroke=1, fill=0)
        c.setFont('Helvetica-Bold', 10.5); c.setFillColor(BROWN); c.drawString(32, y - 4, t)
        c.setFont('Helvetica', 8.5); c.setFillColor(GREY); c.drawString(150, y - 4, hint); c.setFillColor(black)
        boxes(c, 32, y - 26, 'Tick one:', opts, gap=12)
        if extra: c.setFont('Helvetica', 9); c.drawRightString(W - 32, y - 40, extra)
        y -= 64
    y -= 4
    c.setFont('Helvetica-Bold', 10); c.drawString(24, y, 'Photo points taken (tick):  1 [  ]   2 [  ]   3 [  ]   4 [  ]          Drone flight today:  Yes [  ]   No [  ]')
    y -= 24; c.drawString(24, y, 'What changed since the last visit? Any threats (fire, sand mining, new paths)?')
    c.setStrokeColor(LINE)
    for i in range(4): c.line(24, y - 20 - i * 20, W - 24, y - 20 - i * 20)
    footer(c, W, 'F4')


def page_attend(c):
    W, H = landscape(A4)
    header(c, W, H, 'F8', 'Attendance register', 'Orientation, training, meeting or monitoring visit. Everyone signs. Nobody under 18 is registered as a data collector.')
    y = H - 104
    field(c, 24, y, 'Activity:', 330); field(c, 340, y, 'Date:', 470); field(c, 480, y, 'Venue:', W - 24)
    y -= 22; boxes(c, 24, y, 'Type:', ['Inception meeting', 'Orientation', 'Training', 'Monitoring visit', 'Workshop', 'TWG meeting', 'Other']);
    y -= 22; boxes(c, 24, y, 'District:', DISTRICTS + ['All']); field(c, 420, y, 'Facilitator:', W - 24)
    y -= 8
    cols = [('No.', 28), ('Full name', 170), ('Role\n(DC, mentor, officer ...)', 110), ('Sex\nF / M', 38), ('Age', 34), ('Phone', 92), ('Raincoat\nsize', 54), ('Gumboot\nsize', 54), ('Organisation /\nvillage', 120), ('Signature', W - 48 - 700)]
    yb = table(c, 24, y, cols, 13, rowh=24, headh=30)
    c.setFont('Helvetica', 8)
    for i in range(13): c.drawCentredString(38, y - 30 - i * 24 - 15, str(i + 1))
    c.setFont('Helvetica', 9); c.drawString(24, yb - 16, 'Total present: ______   of whom female: ______          Facilitator signature: ______________________')
    footer(c, W, 'F8')


def page_mentor(c):
    W, H = landscape(A4)
    header(c, W, H, 'F10', 'Mentoring log (youth green enterprises)', 'One line per mentoring contact. Target: every enterprise at least once a month.')
    y = H - 104
    field(c, 24, y, 'Mentor:', 330); boxes(c, 340, y, 'District:', DISTRICTS)
    y -= 8
    cols = [('Date\n(dd/mm)', 54), ('Enterprise name', 160), ('Contact\nIn person / Phone', 92), ('Topic discussed', 170), ('Agreed next step', 170), ('Growth plan\nNone / Draft / Done', 96), ('Initials', W - 48 - 742)]
    table(c, 24, y, cols, 13, rowh=26, headh=30)
    footer(c, W, 'F10')


def build(path, pages):
    c = canvas.Canvas(path, pagesize=A4)
    c.setTitle('Wetlands field forms (paper backup)'); c.setAuthor('Plant One Tree'); c.setSubject('Wetlands Monitoring, Evaluation and Learning')
    for fn, size in pages:
        c.setPageSize(size); fn(c); c.showPage()
    c.save()


ALL = [(page_guide, A4), (page_site, A4), (page_clarity, landscape(A4)), (page_flow, A4), (page_score, A4), (page_attend, landscape(A4)), (page_mentor, landscape(A4))]
if __name__ == '__main__':
    import sys
    out = sys.argv[1]
    build(out + '/Wetlands_field_forms_pack.pdf', ALL)
    names = ['GUIDE_How_to_record', 'F1_Site_visit', 'F2_Clarity_tube', 'F3_Velocity_head_rod', 'F4_Wetland_scorecard', 'F8_Attendance', 'F10_Mentoring_log']
    for n, pg in zip(names, ALL):
        build(f'{out}/{n}.pdf', [pg])
    print('done')
