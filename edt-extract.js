/* Extracteur d'emploi du temps ISGE-BF (PDF Excel : une page par classe).
   Utilisation : extractEDT(pdfjsLib, arrayBuffer) -> Promise<{semaine:"AAAA-MM-JJ", pages:{"IC1-A":1}, classes:{"IC1-A":{Lun:[[debut,fin,matiere,salle,prof]],...}}, warnings:[]}>
   Fonctionne dans le navigateur (window.extractEDT) et dans Node (export). */
(function (root) {
  var JOURS = { lundi: "Lun", mardi: "Mar", mercredi: "Mer", jeudi: "Jeu", vendredi: "Ven", samedi: "Sam", dimanche: "Dim" };
  var MOIS = { janvier: 1, "février": 2, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, "août": 8, aout: 8, septembre: 9, octobre: 10, novembre: 11, "décembre": 12, decembre: 12 };
  var RE_JOUR = /^(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/i;
  var RE_HEURE = /^(\d{1,2})\s*[hH]\s*(\d{2})?\s*-\s*(\d{1,2})\s*[hH]\s*(\d{2})?$/;
  var RE_CROCHET = /^\[\s*(\d{1,2})\s*[hH]\s*(\d{2})?\s*[-:à]\s*(\d{1,2})\s*[hH]\s*(\d{2})?\s*\]$/;
  var RE_H1 = /^(\d{1,2})\s*[hH]\s*(\d{2})?$/;
  var RE_PROF = /^(M\.|Mme\b|Mlle\b|Dre?\.?\s|Pre?\.?\s|Prof\b)/;
  var RE_SALLE = /^(Salle|Labo|Laboratoire|Annexe|Amphi|Atelier|Bloc|Bât|Bat|En ligne)\b/i;
  var RE_CLASSE = /^[A-Z0-9]{2,8}([ -][A-Z0-9]{1,6})*$/;

  function hm(h, m) { return ("0" + h).slice(-2) + ":" + (m || "00"); }
  function norm(s) { return s.replace(/\s+/g, " ").trim(); }

  function parseSemaine(txt) {
    var m = /\bdu\s+(\d{1,2})(?:er)?\s+([a-zéûèA-ZÉÛÈ]+)?\s*au\s+(\d{1,2})(?:er)?\s+([a-zéûèA-ZÉÛÈ]+)\s+(\d{4})/i.exec(txt);
    if (!m) return "";
    var low = function (x) { return x.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); };
    var j = +m[1], mo = MOIS[low(m[2] || m[4])], moFin = MOIS[low(m[4])], an = +m[5];
    if (!mo || !moFin) return "";
    if (mo > moFin) an -= 1; // semaine à cheval sur deux années
    return an + "-" + ("0" + mo).slice(-2) + "-" + ("0" + j).slice(-2);
  }

  function pageItems(tc) {
    return tc.items.filter(function (i) { return i.str && i.str.trim(); }).map(function (i) {
      return { s: norm(i.str), x: i.transform[4], y: i.transform[5], w: i.width, cx: i.transform[4] + i.width / 2 };
    });
  }

  function extrairePage(it, warn) {
    // 1. colonnes des jours
    var cand = it.filter(function (i) { return RE_JOUR.test(i.s); });
    // l'en-tête est la ligne qui contient le plus de noms de jours (les dates des devoirs ne comptent pas)
    var best = null, bestN = 0;
    cand.forEach(function (c) { var n = cand.filter(function (d) { return Math.abs(d.y - c.y) < 4; }).length; if (n > bestN) { bestN = n; best = c; } });
    var jours = cand.filter(function (d) { return best && Math.abs(d.y - best.y) < 4; }).sort(function (a, b) { return a.cx - b.cx; });
    if (jours.length < 2) return null;
    var hy = jours[0].y;
    var horaire = it.filter(function (i) { return /^horaires?$/i.test(i.s); })[0];
    var mid0 = horaire ? (horaire.cx + jours[0].cx) / 2 : jours[0].x - 20;
    // bord droit de la colonne des horaires (les textes des cellules peuvent commencer tout près de ce bord)
    var gauche = mid0, bord = it.filter(function (i) { return i.cx < mid0 && (RE_HEURE.test(i.s) || RE_H1.test(i.s) || /^(à|a|horaires?)$/i.test(i.s)); })
      .reduce(function (m, i) { return Math.max(m, i.x + i.w); }, -1e9);
    if (bord > -1e9) gauche = Math.min(mid0, bord + 3);
    var cols = jours.map(function (j, k) {
      var prev = k ? (jours[k - 1].cx + j.cx) / 2 : gauche;
      var next = k < jours.length - 1 ? (j.cx + jours[k + 1].cx) / 2 : 1e9;
      return { jour: JOURS[RE_JOUR.exec(j.s)[1].toLowerCase()], min: prev, max: next };
    });
    // 2. classe et semaine (au-dessus de l'en-tête)
    var haut = it.filter(function (i) { return i.y > hy + 4; });
    var semaine = "", classe = "";
    haut.forEach(function (i) { if (!semaine && /\bdu\s+\d/i.test(i.s)) semaine = parseSemaine(i.s); });
    haut.filter(function (i) { return RE_CLASSE.test(i.s) && !/^emploi/i.test(i.s); })
      .sort(function (a, b) { return b.cx - a.cx; }).slice(0, 1).forEach(function (i) { classe = i.s.replace(/\s+/g, "-"); });
    // 3. lignes horaires : créneaux et pauses
    var labels = it.filter(function (i) { return i.cx < gauche && RE_HEURE.test(i.s) && i.y < hy; });
    var pauses = [], creneaux = [];
    labels.forEach(function (l) {
      var estPause = it.some(function (i) { return /^pause$/i.test(i.s) && Math.abs(i.y - l.y) < 8; });
      var m = RE_HEURE.exec(l.s), o = { y: l.y, debut: hm(m[1], m[2]), fin: hm(m[3], m[4]) };
      (estPause ? pauses : creneaux).push(o);
    });
    var bas = it.filter(function (i) { return /^devoirs? prévus?$/i.test(i.s); })[0];
    // séparateurs (de haut en bas) : en-tête, chaque pause, bas de tableau
    var seps = [hy].concat(pauses.map(function (p) {
      var pz = it.filter(function (i) { return /^pause$/i.test(i.s) && Math.abs(i.y - p.y) < 8; });
      return pz.length ? pz[0].y : p.y;
    })).concat([bas ? bas.y : -1e9]).sort(function (a, b) { return b - a; });
    creneaux.forEach(function (c) {
      c.top = 1e9; c.bot = -1e9;
      seps.forEach(function (s) { if (s > c.y && s < c.top) c.top = s; if (s < c.y && s > c.bot) c.bot = s; });
    });
    if (!creneaux.length) { // format B
      var hs = it.filter(function (i) { return i.cx < gauche && RE_H1.test(i.s) && i.y < hy; }).sort(function (a, b) { return b.y - a.y; });
      for (var k = 0; k + 1 < hs.length; k += 2) {
        var a = RE_H1.exec(hs[k].s), b2 = RE_H1.exec(hs[k + 1].s);
        creneaux.push({ y: (hs[k].y + hs[k + 1].y) / 2, y0: hs[k].y, y1: hs[k + 1].y, debut: hm(a[1], a[2]), fin: hm(b2[1], b2[2]) });
      }
      creneaux.forEach(function (c, k) {
        c.top = k ? (creneaux[k - 1].y1 + c.y0) / 2 : hy;
        c.bot = k < creneaux.length - 1 ? (c.y1 + creneaux[k + 1].y0) / 2 : (bas ? bas.y : -1e9);
      });
    }
    var out = {};
    creneaux.forEach(function (c) {
      var top = c.top, bot = c.bot;
      cols.forEach(function (col) {
        var cell = it.filter(function (i) { return i.y < top - 4 && i.y > bot + 4 && i.cx >= col.min && i.cx < col.max && !(i.cx < gauche); });
        if (!cell.length) return;
        var debut = c.debut, fin = c.fin, lignes = [];
        cell.sort(function (a, b) { return b.y - a.y || a.x - b.x; }).forEach(function (i) {
          var m = RE_CROCHET.exec(i.s);
          if (m) { debut = hm(m[1], m[2]); fin = hm(m[3], m[4]); return; }
          if (/^pause$/i.test(i.s)) return;
          var l = lignes[lignes.length - 1];
          if (l && Math.abs(l.y - i.y) < 3) l.s += " " + i.s; else lignes.push({ y: i.y, s: i.s });
        });
        var mat = [], salle = "", prof = "";
        lignes.forEach(function (l) {
          if (!prof && RE_PROF.test(l.s)) prof = l.s;
          else if (!salle && RE_SALLE.test(l.s)) salle = l.s;
          else mat.push(l.s);
        });
        if (!mat.length) { if (lignes.length && (prof || lignes.length > 1)) warn.push(classe + " " + col.jour + " " + debut + " : cellule sans matière (" + lignes.map(function (l) { return l.s; }).join(" / ") + ")"); return; }
        if (!salle && mat.length > 1 && /^(salle|labo|amphi|annexe|atelier|bloc|b\u00e2t|bat|en ligne)/i.test(mat[mat.length - 1])) salle = mat.pop();
        (out[col.jour] = out[col.jour] || []).push([debut, fin, mat.join(" ").replace(/- /g, "- ").replace(/\s+/g, " "), salle, prof]);
      });
    });
    Object.keys(out).forEach(function (j) { out[j].sort(function (a, b) { return a[0] < b[0] ? -1 : 1; }); });
    return { classe: classe, semaine: semaine, jours: out, devoirs: devoirs(it, bas) };
  }

  function parseDate(s) {
    var m = /(\d{1,2})(?:er)?\s+([a-zéûè]+)\s+(\d{4})/i.exec(s); if (!m) return "";
    var mo = MOIS[m[2].toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")]; if (!mo) return "";
    return m[3] + "-" + ("0" + mo).slice(-2) + "-" + ("0" + m[1]).slice(-2);
  }
  // Tableau "Devoir prévu | Date" sous l'emploi du temps (une ou plusieurs paires de colonnes)
  function devoirs(it, bas) {
    if (!bas) return [];
    var hd = it.filter(function (i) { return /^devoirs? prévus?$/i.test(i.s) && Math.abs(i.y - bas.y) < 4; }).sort(function (a, b) { return a.cx - b.cx; });
    var dt = it.filter(function (i) { return /^dates?$/i.test(i.s) && Math.abs(i.y - bas.y) < 4; }).sort(function (a, b) { return a.cx - b.cx; });
    var rows = it.filter(function (i) { return i.y < bas.y - 4 && !/ISGE-BF|Institut/i.test(i.s); });
    var res = [];
    hd.forEach(function (h, k) {
      var d = dt[k]; if (!d) return;
      var left = k ? (dt[k - 1].cx + h.cx) / 2 : -1e9, mid = (h.cx + d.cx) / 2, right = hd[k + 1] ? (d.cx + hd[k + 1].cx) / 2 : 1e9;
      var noms = rows.filter(function (i) { return i.cx >= left && i.cx < mid; }), dates = rows.filter(function (i) { return i.cx >= mid && i.cx < right; });
      noms.sort(function (a, b) { return b.y - a.y; });
      var report = "";
      noms.forEach(function (n, j) {
        var dd = dates.filter(function (x) { return Math.abs(x.y - n.y) < 4; })[0];
        var nom = (report ? report + " " : "") + n.s; report = "";
        var suiv = noms[j + 1];
        if (!dd && suiv && n.y - suiv.y < 14) { report = nom; return; } // nom sur deux lignes
        if (!dd) dd = dates.filter(function (x) { return Math.abs(x.y - n.y) < 10; })[0];
        res.push([nom, dd ? parseDate(dd.s) : "", dd ? dd.s : ""]);
      });
    });
    return res.filter(function (r) { return r[0]; });
  }

  function extractEDT(pdfjsLib, data) {
    var warn = [];
    return pdfjsLib.getDocument({ data: data }).promise.then(function (doc) {
      var ps = [];
      for (var n = 1; n <= doc.numPages; n++) ps.push(doc.getPage(n).then(function (p) { return p.getTextContent(); }));
      return Promise.all(ps);
    }).then(function (tcs) {
      var res = { semaine: "", classes: {}, pages: {}, devoirs: {}, warnings: warn };
      tcs.forEach(function (tc, k) {
        var r = extrairePage(pageItems(tc), warn);
        if (!r) { warn.push("Page " + (k + 1) + " : pas de tableau reconnu, ignorée."); return; }
        if (!r.classe) { r.classe = "Page " + (k + 1); warn.push("Page " + (k + 1) + " : nom de classe introuvable."); }
        if (r.semaine && !res.semaine) res.semaine = r.semaine;
        if (res.classes[r.classe]) warn.push(r.classe + " apparaît deux fois ; la dernière page est gardée.");
        res.classes[r.classe] = r.jours; res.pages[r.classe] = k + 1; if (r.devoirs.length) res.devoirs[r.classe] = r.devoirs;
      });
      return res;
    });
  }
  root.extractEDT = extractEDT;
  if (typeof module !== "undefined" && module.exports) module.exports = extractEDT;
})(typeof window !== "undefined" ? window : globalThis);
