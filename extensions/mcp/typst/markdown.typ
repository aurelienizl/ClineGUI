// Markdown is read as data. Never evaluate document text as Typst.
#let lines = read("source.md").split("\n").map(line => line.trim())
#let first = lines.find(line => line.starts-with("# "))
#let title = if first == none { "Technical document" } else { first.slice(2) }
#let navy = rgb("#12304a")
#let teal = rgb("#006d70")
#set document(title: title)
#set text(font: "Libertinus Serif", size: 11pt, fill: navy)
#set page(paper: "a4", margin: (x: 20mm, top: 26mm, bottom: 23mm),
  header: [
    #text(size: 9pt, fill: teal, weight: "bold")[ENGINEERING / TECHNICAL DOCUMENT]
    #v(3pt)
    #line(length: 100%, stroke: 1.3pt + teal)
  ],
  footer: [
    #line(length: 100%, stroke: 0.6pt + teal)
    #text(size: 9pt)[#title #h(1fr) Page #context counter(page).display("1 / 1", both: true)]
  ])
#set heading(numbering: "1.1")
#show heading: it => text(fill:teal, it)
#let cells(line) = line.trim("|").split("|").map(cell => cell.trim())
#{
  let i = 0
  while i < lines.len() {
    let line = lines.at(i)
    i += 1
    if line == "" { continue }
    if line.starts-with("# ") {
      block(fill:rgb("#eaf2f4"), inset:14pt, width:100%, stroke:(left:3pt + teal),
        text(size:21pt, weight:"bold", line.slice(2)))
    } else if line.starts-with("## ") {
      heading(level:1, line.slice(3))
    } else if line.starts-with("### ") {
      heading(level:2, line.slice(4))
    } else if line.starts-with("|") and i < lines.len() and lines.at(i).match(regex("^\\|[ :|-]+$")) != none {
      let headers = cells(line)
      i += 1
      let rows = ()
      while i < lines.len() and lines.at(i).starts-with("|") {
        let row = cells(lines.at(i))
        if row.len() != headers.len() { panic("Inconsistent table columns") }
        rows.push(row)
        i += 1
      }
      table(columns:(1fr,) * headers.len(), stroke:0.4pt + rgb("#c0d2d6"), inset:6pt,
        fill:(_, y) => if y == 0 { navy } else if calc.even(y) { rgb("#eaf2f4") },
        table.header(..headers.map(h => text(fill:white, weight:"bold", h))),
        ..rows.flatten())
    } else if line.starts-with("- ") or line.starts-with("* ") {
      list.item(line.slice(2))
    } else {
      par(line)
    }
  }
}
