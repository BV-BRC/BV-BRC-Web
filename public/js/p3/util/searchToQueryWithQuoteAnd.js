define(['./rqlValue'], function (rqlValue) {
  function addQuotes(str) {
    // addQuotes to str if str doesn't have quotes
    var quoted = str;
    if (str.charAt(0) == '"' && str.charAt(str.length - 1) == '"') {
      quoted = str;
    } else {
      quoted = '"' + str + '"';
    }

    return quoted;
  }

  // function removeLastSpecialChar(str) {
  //   var newstr = str;
  //   if (str.charAt(str.length - 1) == ',' || str.charAt(str.length - 1) == ';') {
  //     newstr = str.substring(0, str.length - 1);
  //   }

  //   return newstr;
  // }

  return function parseExpression(expression, field) {
    // console.log("Parse Expression: ", expression, field);

    var exprs = [];
    var exp = '';
    var expField = '';
    var openParans = 0;
    var subExp = '';
    var preOp = false;
    var prev = false;
    var ors = false;
    var quoted = false;

    for (var i = 0; i < expression.length; i++) {
      var curChar = expression[i];
      // console.log("curChar: ", curChar, i);
      switch (curChar) {
        case '"':
          if (!quoted) {
            quoted = true;
            exp = '"';
          } else {
            exp += '"';
            quoted = false;
          }
          break;
        case '(':
          openParans++;
          break;
        case ')':
          openParans--;

          if (openParans < 1) {
            var sub = parseExpression(subExp, expField);
            exprs.push(sub);
            subExp = '';
            expField = '';
          } else {
            throw Error("Unexpected ')' at character " + i);

          }

          // end current expression
          break;
        case ' ':
          if (openParans > 0) {
            subExp += curChar;
          } else if (quoted) {
            exp += curChar;
          } else if (exp) {
            // console.log("EXP: ", exp, "ORs: ", ors);
            if (exp.toLowerCase() == 'not') {
              preOp = 'not';
              exp = '';
              break;
            } else if (exp.toLowerCase() == 'or') {
              if (!ors) {
                var pe = exprs.pop();
                ors = [field ? prev : pe];
              }
              exp = '';
              // console.log("new ORs", ors);
              break;
            } else if (exp.toLowerCase() == 'and') {
              exp = '';
              break;
            }


            if (expField) {
              if (preOp == 'not') {
                exprs.push('ne(' + rqlValue.encode(expField) + ','  + rqlValue.encode(exp) + ')');
                preOp = false;
              } else {
                if (ors && ors.length > 1) {
                  exprs.push('in(' + rqlValue.encode(expField) + ',(' + ors.map(function (v) { return rqlValue.encode(v); }).join(',') + '))');
                  ors = false;
                } else {
                  exprs.push('eq(' + rqlValue.encode(expField) + ','  + rqlValue.encode(exp) + ')');
                }
              }
              expField = '';
            } else {
              var e = 'keyword(' + rqlValue.encode(addQuotes(exp)) + ')';

              if (preOp == 'not') {
                exprs.push('not(' + e + ')');
                preOp = false;
              } else if (ors) {
                if (field) {
                  ors.push(exp);
                } else {
                  ors.push(e);
                }
              } else {
                exprs.push(e);
              }
            }
            prev = exp;
            exp = '';

          }
          break;

        case ':':
          if (openParans > 0) {
            subExp += curChar;
            break;
          }

          if (exp) {
            expField = exp;
            exp = '';
          } else {
            throw Error("Unexpected ':' at character " + i);
          }
          break;
        default:
          // console.log("Default Char Handler");
          if (openParans > 0) {
            subExp += curChar;
            break;
          }
          exp += curChar;
          break;
      }

    }

    // console.log("Finalize Expressions.  Expr:  ", exp, "ors: ", ors);
    var e;
    if (exp) {
      if (preOp == 'not') {
        if (expField) {
          exprs.push('ne(' + rqlValue.encode(expField) + ',' + rqlValue.encode(exp) + ')');
        } else {
          exprs.push('not(keyword(' + rqlValue.encode(addQuotes(exp)) + '))');
        }
        preOp = false;
      } else {
        if (expField) {
          e = 'eq(' + rqlValue.encode(expField) + ','  + rqlValue.encode(exp) + ')';
          expField = '';
        } else {
          e = 'keyword(' + rqlValue.encode(addQuotes(exp)) + ')';
        }

        if (ors) {
          if (field) {
            ors.push(exp);
            exprs.push('in(' + rqlValue.encode(field) + ',(' + ors.map(function (v) { return rqlValue.encode(v); }).join(',') + '))');
          } else {
            ors.push(e);
            exprs.push('or(' + ors.join(',') + ')');
          }
          ors = false;
        } else {
          exprs.push(e);
        }

      }

    }


    if (exprs.length == 1) {
      return exprs[0];
    }
    return 'and(' + exprs.join(',') + ')';

  };

});

