// Markdown is inert data. No document text is evaluated as Typst.
#let lines = read("source.md").split("\n").map(line => line.trim())
#let first = lines.find(line => line.starts-with("# "))
#let title = if first == none { "Technical document" } else { first.slice(2) }
#let navy = rgb("#12304a")
#let teal = rgb("#006d70")
#let pale = rgb("#eaf2f4")
#let rule = rgb("#c0d2d6")
#set document(title: title)
#set text(font: "Libertinus Serif", size: 11.5pt, fill: navy)
#set par(leading: 0.78em)
#set page(paper: "a4", margin: (x: 20mm, top: 24mm, bottom: 21mm),
  header: [
    #text(size: 9pt, fill: teal, weight: "bold")[ENGINEERING / TECHNICAL DOCUMENT]
    #v(3pt)
    #line(length: 100%, stroke: 1.3pt + teal)
  ],
  footer: [
    #line(length: 100%, stroke: 0.6pt + teal)
    #text(size: 9pt)[#if title.clusters().len() > 68 { title.clusters().slice(0, 60).join() + "…" } else { title } #h(1fr) Page #context counter(page).display("1 / 1", both: true)]
  ])
#set heading(numbering: "1.1")
#show heading: it => block(above: 19pt, below: 9pt, sticky: true,
  text(size: if it.level == 1 { 16pt } else { 13pt }, fill: teal, it))
#let cells(line) = line.slice(1, -1).split("|").map(cell => cell.trim())
#let invalid(i, kind) = panic("MD-" + str(i) + "-" + kind)
#let diagram(line, i) = {
  let flow = line.starts-with("@flow")
  let parts = line.slice(5).split("|").map(s => s.trim())
  let caption = parts.first()
  let items = parts.slice(1)
  if parts.contains("") or items.len() > (if flow { 5 } else { 8 }) or items.len() < (if flow { 2 } else { 1 }) {
    invalid(i, if flow { "flow" } else { "bars" })
  }
  block(width: 100%, breakable: false, inset: 13pt, stroke: 0.6pt + rule, radius: 3pt)[
    #set text(size: 11pt)
    #if flow {
      let boxes = ()
      for (index, label) in items.enumerate() {
        if index > 0 { boxes.push(text(fill: teal, size: 15pt, "→")) }
        boxes.push(block(width: 100%, fill: if index == 0 { teal } else { pale },
          radius: 2pt, inset: (x: 4pt, y: 8pt),
          text(fill: if index == 0 { white } else { navy }, weight: "bold", label)))
      }
      grid(columns: (1fr, 20pt) * (items.len() - 1) + (1fr,), align: center + horizon, ..boxes)
    } else {
      let data = items.map(s => {
        let pair = s.split("=").map(p => p.trim())
        if pair.len() != 2 or pair.first() == "" or pair.last().match(regex("^[0-9]{1,12}([.][0-9]+)?$")) == none {
          invalid(i, "bars")
        }
        pair
      })
      let peak = calc.max(..data.map(row => float(row.last())))
      let rows = ()
      for (label, value) in data {
        let ratio = if peak == 0 { 0 } else { float(value) / peak }
        rows.push(text(label))
        rows.push(block(width: 100%, height: 10pt, fill: pale,
          block(width: ratio * 100%, height: 10pt, fill: teal)))
        rows.push(align(right, text(weight: "bold", value)))
      }
      grid(columns: (30%, 1fr, auto), align: horizon, column-gutter: 10pt, row-gutter: 10pt, ..rows)
    }
    #v(5pt)
    #align(center, text(fill: teal, weight: "bold", caption))
  ]
}
#{
  let i = 0
  while i < lines.len() {
    let line = lines.at(i)
    i += 1
    if line == "" { continue }
    if line.starts-with("# ") {
      block(fill: pale, inset: 14pt, width: 100%, stroke: (left: 3pt + teal),
        text(size: 21pt, weight: "bold", line.slice(2)))
    } else if line.starts-with("## ") {
      heading(level: 1, line.slice(3))
    } else if line.starts-with("### ") {
      heading(level: 2, line.slice(4))
    } else if line == "@page" {
      pagebreak(weak: true)
    } else if line.match(regex("^@(flow|bars)( |$)")) != none {
      diagram(line, i)
    } else if line == "@field" {
      invalid(i, "field")
    } else if line.starts-with("@field ") {
      block(width: 100%, above: 14pt, below: 10pt, inset: (top: 10pt))[
        #text(weight: "bold", size: 10pt, line.slice(7))
        #h(6pt)#box(width: 1fr, std.line(length: 100%, stroke: 0.6pt + navy))
      ]
    } else if line.match(regex("^[-*] \\[[ xX]\\] ")) != none {
      block(grid(columns: (12pt, 1fr), gutter: 5pt,
        square(size: 10pt, stroke: 0.8pt + teal, inset: 0pt,
          align(center + horizon, if line.at(3) != " " { text(fill: teal, weight: "bold", "×") })),
        line.slice(6)))
    } else if line.starts-with("|") and i < lines.len() and lines.at(i).match(regex("^\\|[ :|-]+$")) != none {
      if line.len() < 2 or lines.at(i).len() < 2 or not line.ends-with("|") or not lines.at(i).ends-with("|") { invalid(i, "table") }
      let headers = cells(line)
      if cells(lines.at(i)).len() != headers.len() { invalid(i + 1, "table") }
      i += 1
      let rows = ()
      while i < lines.len() and lines.at(i).starts-with("|") {
        let row = lines.at(i)
        i += 1
        if row.len() < 2 or not row.ends-with("|") or cells(row).len() != headers.len() { invalid(i, "table") }
        rows.push(cells(row))
      }
      table(columns: (1fr,) * headers.len(), stroke: 0.4pt + rule, inset: 8pt,
        fill: (_, y) => if y == 0 { navy } else if calc.even(y) { pale },
        table.header(..headers.map(h => text(fill: white, weight: "bold", h))),
        ..rows.flatten())
    } else if line.starts-with("- ") or line.starts-with("* ") {
      list.item(line.slice(2))
    } else {
      par(line)
    }
  }
}
