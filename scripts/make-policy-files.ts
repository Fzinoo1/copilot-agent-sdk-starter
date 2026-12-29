import { mkdirSync, writeFileSync } from 'node:fs'
import { Document, HeadingLevel, Packer, Paragraph } from 'docx'
import { DOCUMENTS } from '../src/data/documents.js'

// Writes the mock documents as Word files, in one folder per audience, ready to upload to SharePoint.
for (const doc of DOCUMENTS) {
  const folder = `sample-policies/${doc.groups.join('-')}`
  mkdirSync(folder, { recursive: true })
  const file = new Document({
    title: doc.title,
    creator: 'Halden Mere Ltd (fictional)',
    sections: [
      {
        children: [
          new Paragraph({ text: doc.title, heading: HeadingLevel.HEADING_1 }),
          ...doc.paragraphs.map((text) => new Paragraph({ text })),
          new Paragraph({ text: 'Synthetic document. Halden Mere Ltd is a fictional company.' }),
        ],
      },
    ],
  })
  writeFileSync(`${folder}/${doc.title}.docx`, await Packer.toBuffer(file))
}
console.log(`Wrote ${DOCUMENTS.length} files to sample-policies/`)
