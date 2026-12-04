/* eslint-env jest */
const fs = require('fs');
const path = require('path');

/**
 * The download wizard's file name field (first step).
 *
 * Runs the real DownloadFormats.js and DataTypeSelectorStep.js. The step's
 * dojo dependencies are stand-ins: `declare` hands back the property object,
 * `on` records handlers so a test can fire them, and the DOM nodes are plain
 * objects.
 */
function loadAmd(file, stubFor) {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', file), 'utf8');
  let exported;
  // eslint-disable-next-line no-new-func
  new Function('define', src)(function (deps, factory) { exported = factory.apply(null, deps.map(stubFor)); });
  return exported;
}

const DownloadFormats = loadAmd('util/DownloadFormats.js', () => ({}));

function makeStep(dataType) {
  const handlers = [];
  const hidden = new Set();
  const props = loadAmd('widget/download/DataTypeSelectorStep.js', (d) => {
    if (d === 'dojo/_base/declare') return (bases, p) => p;
    if (d === 'dojo/on') return (node, evt, fn) => { handlers.push({ node, evt, fn }); return { remove() {} }; };
    if (d === 'dojo/dom-class') {
      return {
        toggle: (node, cls, on) => { if (on) hidden.add(node); else hidden.delete(node); },
        add: (node) => hidden.add(node),
        remove: (node) => hidden.delete(node)
      };
    }
    if (d === 'dojo/query') return () => ({ forEach() {} });
    if (d === '../../util/DownloadFormats') return DownloadFormats;
    return {};
  });
  const step = Object.create(props);
  Object.assign(step, {
    inherited() {},
    own() {},
    clearError() {},
    notifyDataChanged() {},
    categoriesNode: {},
    fileNameNode: { value: '' },
    fileExtNode: { textContent: '' },
    fileNameResetNode: {},
    context: { dataType },
    _formatHandlers: []
  });
  props.postCreate.call(step);
  const fire = (node, evt, payload) => handlers.filter((h) => h.node === node && h.evt === evt).forEach((h) => h.fn(payload || {}));
  return {
    step, fire, hidden,
    choose: (id) => step._selectFormat(id, 'x'),
    type: (text) => { step.fileNameNode.value = text; fire(step.fileNameNode, 'input'); },
    leave: () => fire(step.fileNameNode, 'blur'),
    resetLinkShown: () => !hidden.has(step.fileNameResetNode)
  };
}

describe('DownloadFormats file name helpers', () => {
  test('the default base name is BVBRC_<the collection that is read>', () => {
    expect(DownloadFormats.getDefaultBaseName('genome', 'tsv')).toBe('BVBRC_genome');
    expect(DownloadFormats.getDefaultBaseName('genome_feature', 'csv')).toBe('BVBRC_genome_feature');
  });

  test('THE POINT: a cross-collection format names the file for the collection it reads, not the grid it came from', () => {
    // genome grid -> feature fasta reads genome_feature
    expect(DownloadFormats.getDefaultBaseName('genome', 'protein_feature+fasta')).toBe('BVBRC_genome_feature');
    expect(DownloadFormats.getDefaultBaseName('genome', 'contig_dna+fasta')).toBe('BVBRC_genome_sequence');
  });

  test('sanitizeBaseName removes what a file name cannot carry and keeps ordinary names', () => {
    const s = DownloadFormats.sanitizeBaseName;
    expect(s('H5N1 genomes 2023')).toBe('H5N1 genomes 2023');
    expect(s('a/b\\c:d*e?f"g<h>i|j')).toBe('a_b_c_d_e_f_g_h_i_j');
    expect(s('x&y=z;w,v%')).toBe('x_y_z_w_v_');
    expect(s('..hidden')).toBe('hidden');
    expect(s('  spaced   out  ')).toBe('spaced out');
    expect(s('bad\u0000\u001fname')).toBe('bad__name');
    expect(s('x'.repeat(300)).length).toBe(100);
    expect(s('')).toBe('');
    expect(s(null)).toBe('');
    expect(s('...')).toBe('');
  });

  test('the saved name always ends with the format\'s own extension', () => {
    const { step, choose } = makeStep('genome');
    choose('tsv'); step._userNamed = true; step.fileNameNode.value = 'report.exe';
    expect(step.getData().filename).toBe('report.exe.tsv');
  });

  test('stripExtension drops only a matching trailing extension, ignoring case, never the whole name', () => {
    const x = DownloadFormats.stripExtension;
    expect(x('flu.tsv', '.tsv')).toBe('flu');
    expect(x('flu.TSV', '.tsv')).toBe('flu');
    expect(x('flu.csv', '.tsv')).toBe('flu.csv');
    expect(x('flu.tsv.txt', '.tsv')).toBe('flu.tsv.txt');
    expect(x('.tsv', '.tsv')).toBe('.tsv');
    expect(x('tsv', '.tsv')).toBe('tsv');
    expect(x('flu', '')).toBe('flu');
  });
});

describe('the step\'s file name field', () => {
  test('THE POINT: the field shows the default and follows the data type until the user types', () => {
    const t = makeStep('genome');
    t.choose('tsv');
    expect(t.step.fileNameNode.value).toBe('BVBRC_genome');
    expect(t.step.fileExtNode.textContent).toBe('.tsv');

    t.choose('protein_feature+fasta');           // reads genome_feature, a different extension
    expect(t.step.fileNameNode.value).toBe('BVBRC_genome_feature');
    expect(t.step.fileExtNode.textContent).toBe('.faa');
    expect(t.step.getData().filename).toBe('BVBRC_genome_feature.faa');
  });

  test('a name the user typed survives a change of data type; only the extension follows', () => {
    const t = makeStep('genome');
    t.choose('tsv');
    t.type('H5N1 genomes');
    t.choose('csv');
    expect(t.step.fileNameNode.value).toBe('H5N1 genomes');
    expect(t.step.fileExtNode.textContent).toBe('.csv');
    expect(t.step.getData().filename).toBe('H5N1 genomes.csv');
  });

  test('"use default" appears only for a typed name, and restores the default', () => {
    const t = makeStep('genome');
    t.choose('tsv');
    expect(t.resetLinkShown()).toBe(false);
    t.type('mine');
    expect(t.resetLinkShown()).toBe(true);
    t.fire(t.step.fileNameResetNode, 'click');
    expect(t.step.fileNameNode.value).toBe('BVBRC_genome');
    expect(t.resetLinkShown()).toBe(false);
    t.choose('csv');
    expect(t.step.fileNameNode.value).toBe('BVBRC_genome'); // follows again
  });

  test('emptying the field and leaving it gives the default back', () => {
    const t = makeStep('genome_feature');
    t.choose('tsv');
    t.type('mine'); t.type('');
    t.leave();
    expect(t.step.fileNameNode.value).toBe('BVBRC_genome_feature');
    expect(t.step.getData().filename).toBe('BVBRC_genome_feature.tsv');
  });

  test('leaving the field tidies what is shown, so what you see is what is sent', () => {
    const t = makeStep('genome');
    t.choose('tsv');
    t.type('my*genomes: v2');
    t.leave();
    expect(t.step.fileNameNode.value).toBe('my_genomes_ v2');
    expect(t.step.getData().filename).toBe('my_genomes_ v2.tsv');
  });

  test('a name that sanitizes to nothing falls back to the default rather than saving ".tsv"', () => {
    const t = makeStep('genome');
    t.choose('tsv');
    t.type('...');
    expect(t.step.getData().filename).toBe('BVBRC_genome.tsv');
  });

  test('THE POINT: typing the extension does not double it (flu.tsv saves as flu.tsv, not flu.tsv.tsv)', () => {
    const t = makeStep('genome');
    t.choose('tsv');
    t.type('flu.tsv');
    expect(t.step.getData().filename).toBe('flu.tsv');   // before the field is left
    t.leave();
    expect(t.step.fileNameNode.value).toBe('flu');        // and what is shown matches
    expect(t.step.getData().filename).toBe('flu.tsv');
  });

  test('a name typed with the old extension is not doubled when the format changes', () => {
    const t = makeStep('genome');
    t.choose('tsv');
    t.type('flu.tsv');                // not left yet
    t.choose('csv');
    expect(t.step.fileNameNode.value).toBe('flu');
    expect(t.step.getData().filename).toBe('flu.csv');
  });

  test('a name that is only the extension is kept as a name, not emptied', () => {
    const t = makeStep('genome');
    t.choose('tsv');
    t.type('tsv');
    expect(t.step.getData().filename).toBe('tsv.tsv');
  });

  test('THE POINT: / and \\ cannot be typed into the field', () => {
    const t = makeStep('genome');
    t.choose('tsv');
    for (const ch of ['/', '\\', 'a/b']) {
      let prevented = false;
      t.fire(t.step.fileNameNode, 'beforeinput', { data: ch, preventDefault() { prevented = true; } });
      expect(prevented).toBe(true);
    }
    let prevented = false;
    t.fire(t.step.fileNameNode, 'beforeinput', { data: 'a', preventDefault() { prevented = true; } });
    expect(prevented).toBe(false);
  });

  test('/ and \\ that get in anyway (a paste) are removed at once, and the caret stays put', () => {
    const t = makeStep('genome');
    t.choose('tsv');
    const node = t.step.fileNameNode;
    node.selectionStart = 6;               // caret at the end of the six typed characters
    node.setSelectionRange = (a, b) => { node.caret = [a, b]; };
    t.type('a/b\\cd');
    expect(node.value).toBe('abcd');
    expect(node.caret).toEqual([4, 4]);    // two of the six characters before the caret were separators
    expect(t.step.getData().filename).toBe('abcd.tsv');
  });

  test('a name that is only separators is not a typed name', () => {
    const t = makeStep('genome');
    t.choose('tsv');
    t.type('/\\//');
    expect(t.step._userNamed).toBe(false);
    expect(t.step.getData().filename).toBe('BVBRC_genome.tsv');
  });

  test('reset() clears the typed name', () => {
    const t = makeStep('genome');
    t.choose('tsv'); t.type('mine');
    t.step.reset();
    expect(t.step._userNamed).toBe(false);
    expect(t.step.fileNameNode.value).toBe('');
  });
});

describe('wiring', () => {
  const read = (...p) => fs.readFileSync(path.join(__dirname, '..', '..', '..', ...p), 'utf8');

  test('the wizard passes the chosen file name into the download spec', () => {
    expect(read('widget/download/UnifiedDownloadWizard.js')).toMatch(/filename: dataTypeData\.filename \|\| null/);
  });

  test('THE POINT: the server-side download tells the data API the name (http_filename), encoded', () => {
    const src = read('util/DownloadExecutor.js');
    expect(src).toMatch(/if \(spec\.filename\) \{\s*actionUrl \+= '&http_filename=' \+ encodeURIComponent\(spec\.filename\);/);
  });

  test('the step\'s page is compact: tight option spacing', () => {
    const css = read('resources/UnifiedDownload.css');
    expect(css).toMatch(/\.dataTypeSelectorStep \.formatOption \{[^}]*padding: 4px 10px;/);
    expect(css).toMatch(/\.dataTypeSelectorStep \.categoryFormats \{[^}]*gap: 0;/);
  });
});
