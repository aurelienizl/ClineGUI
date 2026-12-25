// Edit the control data and body together. Keep the release status factual.
#let company = "Engineering Operations"
#let title = "Equipment handover procedure"
#let doc-id = [ENG-PR-001]
#let revision = [A]
#let status = [Draft]
#let issued = [YYYY-MM-DD]
#let classification = [Internal]
#let navy = rgb("#12304a")
#let teal = rgb("#006d70")
#let pale = rgb("#eaf2f4")
#set document(title: title, author: company)
#set text(font: "Libertinus Serif", size: 11pt, fill: navy, lang: "en")
#set par(leading: 0.65em)
#set page(paper: "a4", margin: (x: 20mm, top: 26mm, bottom: 23mm),
  header: [
    #set text(size: 9pt, weight: "bold")
    #company #h(1fr) #doc-id / Rev. #revision
    #v(3pt)
    #line(length: 100%, stroke: 1.3pt + teal)
  ],
  footer: [
    #line(length: 100%, stroke: 0.6pt + teal)
    #set text(size: 9pt)
    #classification · #status #h(1fr) #doc-id #h(1fr) Page #context counter(page).display("1 / 1", both: true)
  ])
#set heading(numbering: "1.1")
#show heading: it => block(above: 15pt, below: 7pt, sticky: true,
  text(size: if it.level == 1 { 15pt } else { 12pt }, fill: teal, it))
#let register(widths, headers, ..cells) = table(
  columns: widths, stroke: 0.4pt + rgb("#c0d2d6"), inset: 6pt,
  fill: (_, y) => if y == 0 { navy } else if calc.even(y) { pale },
  table.header(..headers.map(h => text(fill: white, weight: "bold", h))),
  ..cells.pos(),
)

#block(fill: pale, width: 100%, inset: 14pt, stroke: (left: 3pt + teal))[
  #text(size: 10pt, fill: teal, weight: "bold")[TECHNICAL PROCEDURE / #status]
  #v(6pt)
  #text(size: 24pt, weight: "bold", title)
  #v(6pt)
  #doc-id · Revision #revision · #issued
]

= Purpose and scope
Define the handover boundary, intended users, applicable equipment and exclusions.
Identify the controlled baseline and linked requirements.

= Document control
#register((1fr, 1fr, 1fr), ([Function], [Responsible role], [Record]),
  [Prepared by], [Engineering], [Draft],
  [Technical review], [Operations], [Pending],
  [Release authority], [Quality], [Pending],
)

= Revision history
#register((16%, 26%, 1fr), ([Revision], [Date], [Change and reference]),
  revision, issued, [Initial draft for review.],
)

= Preconditions and safety
Specify qualifications, required records and approved operating limits.
#block(width: 100%, fill: pale, inset: 10pt)[
  *Hold point* — Stop if the baseline, authorization or applicable safety procedure is missing.
  Refer the decision to the responsible role.
]

#pagebreak()
= Procedure
For each step specify the responsible role, action, acceptance criterion and record.
#register((10%, 28%, 1fr, 25%), ([ID], [Role and action], [Expected result], [Evidence]),
  [01], [Engineering checks the baseline.], [Approved identifier matches the controlled register.], [Record ID pending],
  [02], [Operations reviews the handover.], [All mandatory checks have recorded outcomes.], [Review pending],
)

#let stage(label) = block(width: 100%, fill: pale, inset: 7pt, radius: 2pt, align(center, label))
#figure(
  grid(columns: (1fr, 22pt, 1fr, 22pt, 1fr), align: center + horizon,
    stage[Inspect], [→], stage[Review], [→], stage[Decide]),
  caption: [Handover sequence],
)

= Verification and traceability
#register((20%, 1fr, 24%, 18%), ([Requirement], [Verification method], [Evidence], [Result]),
  [REQ-01], [Compare baseline identifiers at step 01.], [Pending], [Open],
  [REQ-02], [Review acceptance records at step 02.], [Pending], [Open],
)

#let bar(label, count) = grid(columns: (24%, 1fr, 8%), gutter: 8pt, align: left + horizon,
  label, block(width: count * 10%, height: 8pt, fill: teal), str(count))
#figure(
  stack(dir: ttb, spacing: 5pt, bar([Accepted], 8), bar([Pending], 2)),
  caption: [Example checks out of ten. Replace with verified counts.],
)

= Handover form
#let field(label) = block(above: 13pt, width: 100%)[
  #strong(label) #h(5pt) #box(width: 1fr, line(length: 100%, stroke: 0.6pt + navy))
]
#field[Equipment ID]
#grid(columns: (12pt, 1fr), gutter: 5pt,
  square(size: 10pt, stroke: 0.8pt + teal), [All required checks have recorded outcomes.])
#field[Decision and date]

= Deviations and recovery
Record the discrepancy, affected requirement and decision owner. Suspend handover.
Reference the approved recovery procedure and define the checks required to resume.

= References and release
List controlled sources with revision and section. Resolve open items and link review evidence
before issue. Printed copies require a revision check against the master.
