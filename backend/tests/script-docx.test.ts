import { test } from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { Hono } from 'hono'
import { default as routes } from '../src/routes/upload.ts'

test('Word upload extracts paragraphs and table text without saving a file', async () => {
  const zip = new JSZip()
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
  zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  zip.file('word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>第一集</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>人物对白</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>')
  const data = await zip.generateAsync({ type: 'uint8array' })
  const form = new FormData()
  form.append('file', new File([data as BlobPart], 'script.docx'))
  const app = new Hono().route('/upload', routes)
  const response = await app.request('/upload/script-docx', { method:'POST', body:form })
  const json = await response.json() as any
  assert.equal(response.status, 200)
  assert.match(json.data.text, /第一集/)
  assert.match(json.data.text, /人物对白/)
  const invalid = new FormData(); invalid.append('file', new File(['bad'], 'script.docx'))
  assert.equal((await app.request('/upload/script-docx', {method:'POST',body:invalid})).status, 400)
})
