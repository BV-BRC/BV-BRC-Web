'use strict';

define(['./PathJoin'], function (PathJoin) {
  var title = 'Subspecies Classification Report';
  var treeRoute = '/view/PhylogeneticTree2/';
  var treeLabel = /^VIEW TREE(?: FOR ALL)?$/;
  var unsafePathCharacter = /[\\\u0000-\u001f\u007f]/; // eslint-disable-line no-control-regex

  function treeHref(href, folder, origin) {
    // Read the relative file from old links. The saved host and job folder can
    // both be stale, so build the destination from the current Web context.
    if (!href || !/^(https?:\/\/|\/view\/PhylogeneticTree2(?:[/?]|$))/i.test(href) || unsafePathCharacter.test(href)) {
      return null;
    }
    var saved;
    try {
      saved = new URL(href, origin);
    } catch (error) {
      return null;
    }
    if (saved.username || saved.password || (saved.pathname !== treeRoute && saved.pathname + '/' !== treeRoute)) {
      return null;
    }
    var query = saved.searchParams;
    var paths = query.getAll('wsTreeFile');
    // Older reports interpolate the job folder without encoding it. The fixed
    // option suffix separates that raw path even if it contains '&' or '#'.
    var legacy = href.match(/\?wsTreeFile=(\/.*\/details\/[\w. -]+\.tre)&fileType=nwk&isClassification=1(?:&initialValue=([^&#]*))?$/);
    if (legacy && legacy.index === href.indexOf('?') && !href.slice(0, legacy.index).includes('#') && /[&#]/.test(legacy[1]) && !legacy[1].includes('&wsTreeFile=')) {
      paths = [legacy[1]];
      query = new URLSearchParams(legacy[2] === undefined ? '' : 'initialValue=' + legacy[2]);
    } else if (saved.hash) {
      return null;
    }
    if (paths.length !== 1) {
      return null;
    }
    var treePath = paths[0];
    var match = treePath.match(/(?:^|\/)details\/([^/]+\.tre)$/i);
    if (!match || unsafePathCharacter.test(treePath) || /(?:^|\/)\.{1,2}(?:\/|$)/.test(treePath) || /%(?:2f|5c|00)/i.test(match[1])) {
      return null;
    }

    var path = PathJoin(folder, 'details', match[1]);
    var url = origin + treeRoute + '?wsTreeFile=' + encodeURIComponent(path) + '&fileType=nwk&isClassification=1';
    if (query.has('initialValue')) {
      url += '&initialValue=' + encodeURIComponent(query.get('initialValue'));
    }
    return url;
  }

  function addTreeLink(doc, node, source, folder) {
    var href = treeHref(source.getAttribute('href'), folder, doc.location.origin);
    if (!href) {
      node.appendChild(doc.createTextNode('Tree unavailable'));
      return;
    }
    var link = doc.createElement('a');
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = source.textContent.trim();
    node.appendChild(link);
  }

  function render(html, folder, doc) {
    // Parse in inert template content. Only text, numeric table spans, and
    // checked tree references cross into the application DOM.
    var template = doc.createElement('template');
    template.innerHTML = html;
    var source = template.content;
    var heading = source.querySelector('h1');
    var result = source.querySelector('table#result-table');
    if (!heading || heading.textContent.trim() !== title || !result) {
      return null;
    }

    var report = doc.createElement('section');
    report.className = 'subspecies-classification-report';
    var date = source.querySelector('.report-info');
    if (date && date.textContent.trim()) {
      var info = doc.createElement('p');
      info.textContent = date.textContent.trim();
      report.appendChild(info);
    }
    var reportTitle = doc.createElement('h1');
    reportTitle.textContent = title;
    report.appendChild(reportTitle);

    Array.from(source.querySelectorAll('a[href]')).filter(function (link) {
      return link.textContent.trim() === 'VIEW TREE FOR ALL' && !link.closest('table');
    }).forEach(function (link) {
      var paragraph = doc.createElement('p');
      addTreeLink(doc, paragraph, link, folder);
      report.appendChild(paragraph);
    });

    [result, source.querySelector('table#error-table')].filter(Boolean).forEach(function (table) {
      var output = doc.createElement('table');
      output.className = 'p3basic striped';
      Array.from(table.rows).forEach(function (row) {
        var outputRow = output.insertRow();
        Array.from(row.cells).forEach(function (cell) {
          var outputCell = doc.createElement(cell.localName);
          outputCell.colSpan = cell.colSpan;
          outputCell.rowSpan = cell.rowSpan;
          var link = Array.from(cell.querySelectorAll('a')).find(function (anchor) {
            return treeLabel.test(anchor.textContent.trim());
          });
          if (link && table === result) {
            addTreeLink(doc, outputCell, link, folder);
          } else {
            outputCell.textContent = cell.textContent;
          }
          outputRow.appendChild(outputCell);
        });
      });
      report.appendChild(output);
    });
    return report;
  }

  return { render: render, treeHref: treeHref };
});
