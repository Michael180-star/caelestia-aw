import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { isOffice } from '../attachments'
import { officeText } from './office'

const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(`<?xml version="1.0" encoding="UTF-8"?>\n${text}`)])))
const rels = (...list: [id: string, target: string, type?: string][]) => `<Relationships>${list.map(([id, target, type = 'x']) => `<Relationship Id="${id}" Type="http://schemas/${type}" Target="${target}"/>`).join('')}</Relationships>`

const shape = (body: string, type = '') => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="x"/><p:cNvSpPr/><p:nvPr>${type ? `<p:ph type="${type}"/>` : ''}</p:nvPr></p:nvSpPr><p:txBody><a:bodyPr/>${body}</p:txBody></p:sp>`
const line = (text: string, level = 0) => `<a:p>${level ? `<a:pPr lvl="${level}"/>` : ''}<a:r><a:rPr lang="de"/><a:t>${text}</a:t></a:r></a:p>`
const run = (text: string, baseline = 0) => `<a:r><a:rPr${baseline ? ` baseline="${baseline}"` : ''}/><a:t>${text}</a:t></a:r>`
const slide = (inner: string, attrs = '') => `<p:sld${attrs}><p:cSld><p:spTree>${inner}</p:spTree></p:cSld></p:sld>`

describe('PowerPoint', () => {
  const pptx = (extra: Record<string, string> = {}) =>
    zip({
      'ppt/presentation.xml': '<p:presentation><p:sldIdLst><p:sldId id="256" r:id="rId3"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst></p:presentation>',
      'ppt/_rels/presentation.xml.rels': rels(['rId2', 'slides/slide1.xml'], ['rId3', '/ppt/slides/slide2.xml']),
      'ppt/slides/slide1.xml': slide(shape(line('Zweite Folie'), 'title') + shape(line('Übung &amp; Lösung'))),
      'ppt/slides/slide2.xml': slide(
        shape(line('Säuren &lt; Basen'), 'ctrTitle') +
          shape(`${line('Stark')}<a:p><a:pPr lvl="1"/>${run('H')}${run('2', -25000)}${run('SO')}${run('4', -25000)}${run('2', 30000)}${run('-', 30000)}</a:p>`) +
          shape(line('17'), 'sldNum') +
          '<p:pic><p:nvPicPr><p:cNvPr id="4" name="Grafik 3" descr="Titrationskurve"/></p:nvPicPr><p:blipFill><a:blip r:embed="rId4"/></p:blipFill></p:pic>',
      ),
      'ppt/slides/_rels/slide2.xml.rels': rels(['rId1', '../notesSlides/notesSlide1.xml', 'notesSlide'], ['rId4', '../media/image3.png']),
      'ppt/notesSlides/notesSlide1.xml': `<p:notes><p:cSld><p:spTree>${shape(line('Kommt zum Test!'), 'body')}${shape(line('1'), 'sldNum')}</p:spTree></p:cSld></p:notes>`,
      ...extra,
    })

  it('comes in the order of the show, with raised and lowered digits, pictures and notes', () => {
    expect(officeText('Säuren.pptx', pptx())).toBe(
      ['# Säuren.pptx', '## Folie 1: Säuren < Basen', '- Stark\n  - H_2SO_4^{2-}', '[Bild: Titrationskurve, ppt/media/image3.png]', 'Notizen: Kommt zum Test!', '## Folie 2: Zweite Folie', '- Übung & Lösung'].join('\n\n'),
    )
  })

  it('knows tables, groups, formulas, diagrams and hidden slides', () => {
    const cell = (text: string) => `<a:tc><a:txBody>${line(text)}</a:txBody></a:tc>`
    const table = `<p:graphicFrame><a:graphic><a:graphicData><a:tbl><a:tr>${cell('Stoff')}${cell('pH')}</a:tr><a:tr>${cell('Essig')}${cell('3|4')}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
    const math = '<mc:AlternateContent><mc:Choice Requires="a14"><p:sp><p:txBody><a:p><a14:m><m:oMath><m:r><m:t>c=</m:t></m:r><m:f><m:num><m:r><m:t>n</m:t></m:r></m:num><m:den><m:sSub><m:e><m:r><m:t>V</m:t></m:r></m:e><m:sub><m:r><m:t>L</m:t></m:r></m:sub></m:sSub></m:den></m:f></m:oMath></a14:m></a:p></p:txBody></p:sp></mc:Choice><mc:Fallback><p:sp><p:txBody><a:p><a:r><a:t>Bild davon</a:t></a:r></a:p></p:txBody></p:sp></mc:Fallback></mc:AlternateContent>'
    const art = '<p:graphicFrame><a:graphic><a:graphicData><dgm:relIds r:dm="rId7"/></a:graphicData></a:graphic></p:graphicFrame>'
    const text = officeText(
      'x.PPTX',
      pptx({
        'ppt/slides/slide1.xml': slide(`${table}<p:grpSp>${math}</p:grpSp>${art}`, ' show="0"'),
        'ppt/slides/_rels/slide1.xml.rels': rels(['rId7', '../diagrams/data1.xml']),
        'ppt/diagrams/data1.xml': `<dgm:dataModel><dgm:ptLst><dgm:pt><dgm:t>${line('Edukt')}</dgm:t></dgm:pt><dgm:pt><dgm:t>${line('Produkt')}</dgm:t></dgm:pt></dgm:ptLst></dgm:dataModel>`,
      }),
    )
    expect(text).toContain('## Folie 2 (ausgeblendet)\n\n| Stoff | pH |\n| --- | --- |\n| Essig | 3\\|4 |\n\n- c=(n)/(V_L)\n\n- Edukt\n- Produkt')
    expect(text).not.toContain('Bild davon')
  })
})

describe('Word', () => {
  const docx = (body: string, styles = '', links = '') =>
    zip({ 'word/document.xml': `<w:document><w:body>${body}</w:body></w:document>`, ...(styles && { 'word/styles.xml': `<w:styles>${styles}</w:styles>` }), ...(links && { 'word/_rels/document.xml.rels': links }) })
  const p = (inner: string, props = '') => `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${inner}</w:p>`
  const r = (text: string, props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`

  it('keeps headings, lists, tables and raised digits', () => {
    const table = `<w:tbl><w:tr><w:tc>${p(r('Säure'))}</w:tc><w:tc>${p(r('Base'))}</w:tc></w:tr></w:tbl>`
    const body = [
      p(r('Puffer'), '<w:pStyle w:val="berschrift1"/>'),
      p(`${r('Blut: HCO')}${r('3', '<w:vertAlign w:val="subscript"/>')}${r('-', '<w:vertAlign w:val="superscript"/>')} <w:del>${r('weg')}</w:del>${r('hält')}<w:r><w:br/><w:t>den pH</w:t></w:r>`),
      p(r('erstens'), '<w:numPr><w:ilvl w:val="0"/></w:numPr>'),
      p(r('tiefer'), '<w:numPr><w:ilvl w:val="1"/></w:numPr>'),
      table,
      p('<w:r><w:drawing><wp:inline><wp:docPr id="1" name="Bild 1"/><a:blip r:embed="rId9"/></wp:inline></w:drawing></w:r>'),
    ].join('')
    expect(officeText('Puffer.docx', docx(body, '<w:style w:styleId="berschrift1"><w:name w:val="heading 1"/></w:style>', rels(['rId9', 'media/image1.jpeg'])))).toBe(['# Puffer.docx', '## Puffer', 'Blut: HCO_3^-hält\nden pH', '- erstens\n  - tiefer', '| Säure | Base |\n| --- | --- |', '[Bild: word/media/image1.jpeg]'].join('\n\n'))
  })

  it('knows lists that come from a style', () => {
    const list = (id: string, name: string) => `<w:style w:styleId="${id}"><w:name w:val="${name}"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr></w:style>`
    const body = p(r('eins'), '<w:pStyle w:val="a"/>') + p(r('tiefer'), '<w:pStyle w:val="b"/>')
    expect(officeText('x.docx', docx(body, list('a', 'List Bullet') + list('b', 'List Bullet 2')))).toBe('# x.docx\n\n- eins\n  - tiefer')
  })
})

describe('Excel', () => {
  it('gives each sheet as a table', () => {
    const bytes = zip({
      'xl/workbook.xml': '<workbook><sheets><sheet name="Messwerte" sheetId="1" r:id="rId1"/><sheet name="Leer" sheetId="2" r:id="rId2"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': rels(['rId1', 'worksheets/sheet1.xml'], ['rId2', 'worksheets/sheet2.xml']),
      'xl/sharedStrings.xml': '<sst><si><t>V in mL</t></si><si><r><t>p</t></r><r><t>H</t></r></si></sst>',
      'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="3"><c r="A3"><v>12.5</v></c><c r="C3" t="inlineStr"><is><t>sauer</t></is></c></row></sheetData></worksheet>',
      'xl/worksheets/sheet2.xml': '<worksheet><sheetData/></worksheet>',
    })
    expect(officeText('Titration.xlsx', bytes)).toBe('# Titration.xlsx\n\n## Messwerte\n\n| V in mL |  | pH |\n| --- | --- | --- |\n| 12.5 |  | sauer |')
  })
})

describe('Excel values', () => {
  it('shows days as days and formulas that were never worked out', () => {
    const bytes = zip({
      'xl/workbook.xml': '<workbook><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': rels(['rId1', 'worksheets/sheet1.xml']),
      'xl/styles.xml': '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd\\.mm\\.yyyy"/><numFmt numFmtId="165" formatCode="0.00 [Red]"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>',
      'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row><c r="A1" s="1"><v>46408</v></c><c r="B1" s="2"><v>46409.5</v></c><c r="C1" s="3"><v>46408</v></c><c r="D1"><f>A1*2</f></c><c r="E1"><f>1+1</f><v>2</v></c></row></sheetData></worksheet>',
    })
    expect(officeText('a.xlsx', bytes)).toContain('| 21.01.2027 | 22.01.2027 | 46408 | =A1*2 | 2 |')
  })
})

describe('anything else', () => {
  it('gives nothing', () => {
    expect(isOffice('a.pptx')).toBe(true)
    expect(isOffice('a.pdf')).toBe(false)
    expect(isOffice('a.ppt')).toBe(false)
    expect(officeText('a.pdf', strToU8('%PDF'))).toBeNull()
    expect(officeText('a.pptx', strToU8('kein Zip'))).toBeNull()
    expect(officeText('a.docx', zip({ 'word/document.xml': '<w:document><w:body/></w:document>' }))).toBeNull()
  })
})
