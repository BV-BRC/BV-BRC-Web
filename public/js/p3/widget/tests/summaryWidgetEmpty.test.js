/* eslint-env jest */
const fs = require('fs');
const path = require('path');

const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');

describe('an empty SummaryWidget collapses to its message', () => {
  test('THE POINT: the widget is flagged empty and its fixed-height nodes are hidden', () => {
    // without this the 175px table/chart node leaves a blank block under "No record found"
    expect(read('../SummaryWidget.js')).toMatch(/domClass\.toggle\(this\.domNode, 'summaryEmpty', data\.length === 0\)/);
    expect(read('../../resources/SummaryWidget.css')).toMatch(/\.SummaryWidget\.summaryEmpty div\.chartNode,\s*\.SummaryWidget\.summaryEmpty div\.tableNode \{\s*display: none;/);
  });
});
