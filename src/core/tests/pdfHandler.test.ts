import { PDFDocument } from 'pdf-lib'
import Form from 'ustaxes/core/irsForms/Form'
import type { Field, FillInstructions } from 'ustaxes/core/pdfFiller'
import { checkbox, radio, text } from 'ustaxes/core/pdfFiller'
import {
  combinePdfs,
  downloadPDF,
  getPdfs
} from 'ustaxes/core/pdfFiller/pdfHandler'

// Fields are created in this order, which is the order the legacy positional
// filler pairs values with.
const blankForm = async (): Promise<PDFDocument> => {
  const pdf = await PDFDocument.create()
  const page = pdf.addPage()
  const form = pdf.getForm()
  form.createTextField('name').addToPage(page, { x: 10, y: 10 })
  form.createCheckBox('agree').addToPage(page, { x: 10, y: 60 })
  const choice = form.createRadioGroup('choice')
  choice.addOptionToPage('yes', page, { x: 10, y: 110 })
  choice.addOptionToPage('no', page, { x: 70, y: 110 })
  return pdf
}

const filledValues = (pdf: PDFDocument) => {
  const form = pdf.getForm()
  return {
    name: form.getTextField('name').getText(),
    agree: form.getCheckBox('agree').isChecked(),
    choice: form.getRadioGroup('choice').getSelected()
  }
}

// A Y2020-Y2023 style form: values are given positionally by fields()
class LegacyForm extends Form {
  sequenceIndex = 0
  constructor(
    readonly tag: string,
    readonly values: Field[]
  ) {
    super()
  }
  fields = (): Field[] => this.values
}

// A Y2024+ style form: values are given by field name. Many such forms still
// define positional fields(), which must not be used for them.
class NamedForm extends Form {
  sequenceIndex = 0
  constructor(
    readonly tag: string,
    readonly instructions: FillInstructions
  ) {
    super()
  }
  fields = (): Field[] => {
    throw new Error(`${this.tag}: positional fields() used`)
  }
  fillInstructions = (): FillInstructions => this.instructions
}

const pagesOfWidths = async (widths: number[]): Promise<PDFDocument> => {
  const pdf = await PDFDocument.create()
  widths.forEach((width) => pdf.addPage([width, 100]))
  return pdf
}

const pageWidths = (pdf: PDFDocument): number[] =>
  pdf.getPages().map((page) => page.getWidth())

const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer =>
  Uint8Array.from(bytes).buffer

describe('downloadPDF', () => {
  const originalFetch = global.fetch
  const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>()

  const respond = (response: Partial<Response>) =>
    fetchMock.mockResolvedValue(response as Response)

  beforeEach(() => {
    global.fetch = fetchMock
  })

  afterAll(() => {
    global.fetch = originalFetch
  })

  it('loads the PDF served at the url', async () => {
    const served = await blankForm()
    served.addPage()
    respond({
      ok: true,
      status: 200,
      statusText: 'OK',
      arrayBuffer: () => served.save().then(toArrayBuffer)
    })

    const pdf = await downloadPDF('/forms/Y2025/irs/f1040.pdf')

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toEqual('/forms/Y2025/irs/f1040.pdf')
    expect(pdf.getPageCount()).toEqual(2)
    expect(
      pdf
        .getForm()
        .getFields()
        .map((f) => f.getName())
    ).toEqual(['name', 'agree', 'choice'])
  })

  it('rejects with the url and HTTP status, without reading the body, when the server answers with an error', async () => {
    const arrayBuffer = jest.fn()
    respond({ ok: false, status: 404, statusText: 'Not Found', arrayBuffer })

    await expect(downloadPDF('/forms/Y2025/irs/f9999.pdf')).rejects.toThrow(
      'Failed to download PDF from "/forms/Y2025/irs/f9999.pdf": 404 Not Found'
    )
    expect(arrayBuffer).not.toHaveBeenCalled()
  })

  it('passes on a network failure', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))

    await expect(downloadPDF('/forms/Y2025/irs/f1040.pdf')).rejects.toThrow(
      'Failed to fetch'
    )
  })

  it('rejects a successful response whose body is not a PDF', async () => {
    const html = Uint8Array.from('<html>offline</html>', (c) => c.charCodeAt(0))
    respond({
      ok: true,
      status: 200,
      statusText: 'OK',
      arrayBuffer: () => Promise.resolve(html.buffer)
    })

    await expect(downloadPDF('/forms/Y2025/irs/f1040.pdf')).rejects.toThrow(
      /No PDF header/
    )
  })
})

describe('combinePdfs', () => {
  it('appends every page of every document, in order', async () => {
    const docs = await Promise.all([
      pagesOfWidths([100, 200]),
      pagesOfWidths([300]),
      pagesOfWidths([400, 500])
    ])

    const merged = await combinePdfs(docs)

    expect(pageWidths(merged)).toEqual([100, 200, 300, 400, 500])
  })

  it('returns an empty document for no input', async () => {
    const merged = await combinePdfs([])

    expect(merged.getPageCount()).toEqual(0)
  })

  it('repeats the pages of a document given twice', async () => {
    const doc = await pagesOfWidths([100, 200])

    const merged = await combinePdfs([doc, doc])

    expect(pageWidths(merged)).toEqual([100, 200, 100, 200])
  })

  it('builds a new document, even from one input, and leaves the inputs unchanged', async () => {
    const first = await pagesOfWidths([100])
    const second = await pagesOfWidths([200])

    const merged = await combinePdfs([first, second])
    const alone = await combinePdfs([first])

    expect(merged).not.toBe(first)
    expect(merged).not.toBe(second)
    expect(alone).not.toBe(first)
    expect(pageWidths(first)).toEqual([100])
    expect(pageWidths(second)).toEqual([200])
  })
})

describe('getPdfs', () => {
  let warn: jest.SpyInstance

  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  })

  afterEach(() => {
    warn.mockRestore()
  })

  describe('forms with fillInstructions', () => {
    it('fills text, checkbox and radio fields by name and locks them', async () => {
      const form = new NamedForm('f1040', [
        text('name', 1234.4),
        checkbox('agree', true),
        radio('choice', { select: 1 })
      ])

      const [pdf] = await getPdfs([[form, await blankForm()]])

      expect(filledValues(pdf)).toEqual({
        name: '1234',
        agree: true,
        choice: 'no'
      })
      const fields = pdf.getForm().getFields()
      expect(fields.map((f) => f.isReadOnly())).toEqual([true, true, true])
    })

    it('does not use positional fields() or warn', async () => {
      const form = new NamedForm('f1040', [text('name', 'Jane')])

      const [pdf] = await getPdfs([[form, await blankForm()]])

      expect(filledValues(pdf).name).toEqual('Jane')
      expect(warn).not.toHaveBeenCalled()
    })
  })

  describe('legacy forms without fillInstructions', () => {
    it('fills fields in PDF order from the rendered positional values', async () => {
      const form = new LegacyForm('f1040', [12.5, true, { select: 0 }])

      const [pdf] = await getPdfs([[form, await blankForm()]])

      expect(filledValues(pdf)).toEqual({
        name: '12.50',
        agree: true,
        choice: 'yes'
      })
    })

    it('warns for each form that still uses the legacy filler', async () => {
      await getPdfs([
        [new LegacyForm('f1040sb', ['Jane']), await blankForm()],
        [new LegacyForm('f8949', ['Joe']), await blankForm()]
      ])

      expect(warn.mock.calls).toEqual([
        [
          'PDF fill warnings:',
          [
            '[f1040sb] Using legacy positional fill — implement fillInstructions() to migrate.'
          ]
        ],
        [
          'PDF fill warnings:',
          [
            '[f8949] Using legacy positional fill — implement fillInstructions() to migrate.'
          ]
        ]
      ])
    })
  })

  it('returns one filled document per form, in the order given', async () => {
    const forms: Array<[Form, PDFDocument]> = [
      [new NamedForm('f1040', [text('name', 'first')]), await blankForm()],
      [new LegacyForm('f1040s1', ['second']), await blankForm()],
      [new NamedForm('f1040s2', [text('name', 'third')]), await blankForm()]
    ]

    const pdfs = await getPdfs(forms)

    expect(pdfs.map((pdf) => filledValues(pdf).name)).toEqual([
      'first',
      'second',
      'third'
    ])
  })

  it('rejects the whole batch when one form cannot be filled', async () => {
    const good = new NamedForm('f1040s1', [text('name', 'ok')])
    const bad = new NamedForm('f1040', [text('missing', 'x')])

    await expect(
      getPdfs([
        [good, await blankForm()],
        [bad, await blankForm()]
      ])
    ).rejects.toThrow('[f1040] Field "missing" (kind: text)')
  })

  it('returns a copy that later fills of the same template do not change', async () => {
    // Downloaders may cache and hand out the same template again in a later
    // call, as src/core/tests/LocalForms.ts does
    const template = await blankForm()

    const [first] = await getPdfs([
      [new NamedForm('f1040', [text('name', 'first')]), template]
    ])
    await getPdfs([
      [new NamedForm('f1040', [text('name', 'second')]), template]
    ])

    expect(first).not.toBe(template)
    expect(filledValues(first).name).toEqual('first')
  })
})
