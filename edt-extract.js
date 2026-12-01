/* Extracteur d'emploi du temps ISGE-BF (PDF Excel : une page par classe).
   Utilisation : extractEDT(pdfjsLib, arrayBuffer) -> Promise<{semaine:"AAAA-MM-JJ", pages:{"IC1-A":1}, classes:{"IC1-A":{Lun:[[debut,fin,matiere,salle,prof]],...}}, warnings:[]}>
   Fonctionne dans le navigateur (window.extractEDT) et dans Node (export). */
(function (root) {
  var JOURS = { lundi: "Lun", mardi: "Mar", mercredi: "Mer", jeudi: "Jeu", vendredi: "Ven", samedi: "Sam", dimanche: "Dim" };
  var MOIS = { janvier: 1, "février": 2, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, "août": 8, aout: 8, septembre: 9, octobre: 10, novembre: 11, "décembre": 12, decembre: 12 };
  var RE_JOUR = /^(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/i;
  var RE_HEURE = /^(\d{1,2})\s*[hH]\s*(\d{2})?\s*-\s*(\d{1,2})\s*[hH]\s*(\d{2})?$/;
  var RE_CROCHET = /^\[\s*(\d{1,2})\s*[hH]\s*(\d{2})?\s*-\s*(\d{1,2})\s*[hH]\s*(\d{2})?\s*\]$/;
  var RE_PROF = /^(M\.|Mme\b|Mlle\b|Dr\.?\s|Pr\.?\s|Prof\b)/;
  var RE_SALLE = /^(Salle|Labo|Laboratoire|Annexe|Amphi|Atelier|Bloc|Bât|Bat|En ligne)\b/i;
  var RE_CLASSE = /^[A-Z]{1,6}\d{0,2}([ -][A-Z0-9]{1,6})*$/;

  function hm(h, m) { return ("0" + h).slice(-2) + ":" + (m || "00"); }
  function norm(s) { return s.replace(/\s+/g, " ").trim(); }

  function parseSemaine(txt) {
    var m = /semaine du\s+(\d{1,2})\s+([a-zéû]+)?\s*au\s+(\d{1,2})\s+([a-zéû]+)\s+(\d{4})/i.exec(txt);
    if (!m) return "";
    var j = +m[1], mo = MOIS[(m[2] || m[4]).toLowerCase()], moFin = MOIS[m[4].toLowerCase()], an = +m[5];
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
    var jours = it.filter(function (i) { return RE_JOUR.test(i.s); }).sort(function (a, b) { return a.cx - b.cx; });
    if (jours.length < 2) return null;
    var hy = jours[0].y;
    var horaire = it.filter(function (i) { return /^horaires?$/i.test(i.s); })[0];
    var gauche = horaire ? (horaire.cx + jours[0].cx) / 2 : jours[0].x - 20;
    var cols = jours.map(function (j, k) {
      var prev = k ? (jours[k - 1].cx + j.cx) / 2 : gauche;
      var next = k < jours.length - 1 ? (j.cx + jours[k + 1].cx) / 2 : 1e9;
      return { jour: JOURS[RE_JOUR.exec(j.s)[1].toLowerCase()], min: prev, max: next };
    });
    // 2. classe et semaine (au-dessus de l'en-tête)
    var haut = it.filter(function (i) { return i.y > hy + 4; });
    var semaine = "", classe = "";
    haut.forEach(function (i) { if (/semaine du/i.test(i.s)) semaine = parseSemaine(i.s); });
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
    var out = {};
    creneaux.forEach(function (c) {
      var top = 1e9, bot = -1e9;
      seps.forEach(function (s) { if (s > c.y && s < top) top = s; if (s < c.y && s > bot) bot = s; });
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
        if (!mat.length) { if (lignes.length) warn.push(classe + " " + col.jour + " " + debut + " : cellule sans matière (" + lignes.map(function (l) { return l.s; }).join(" / ") + ")"); return; }
        if (!salle && mat.length > 1) salle = mat.pop();
        (out[col.jour] = out[col.jour] || []).push([debut, fin, mat.join(" ").replace(/- /g, "- ").replace(/\s+/g, " "), salle, prof]);
      });
    });
    Object.keys(out).forEach(function (j) { out[j].sort(function (a, b) { return a[0] < b[0] ? -1 : 1; }); });
    return { classe: classe, semaine: semaine, jours: out };
  }

  function extractEDT(pdfjsLib, data) {
    var warn = [];
    return pdfjsLib.getDocument({ data: data }).promise.then(function (doc) {
      var ps = [];
      for (var n = 1; n <= doc.numPages; n++) ps.push(doc.getPage(n).then(function (p) { return p.getTextContent(); }));
      return Promise.all(ps);
    }).then(function (tcs) {
      var res = { semaine: "", classes: {}, pages: {}, warnings: warn };
      tcs.forEach(function (tc, k) {
        var r = extrairePage(pageItems(tc), warn);
        if (!r) { warn.push("Page " + (k + 1) + " : pas de tableau reconnu, ignorée."); return; }
        if (!r.classe) { r.classe = "Page " + (k + 1); warn.push("Page " + (k + 1) + " : nom de classe introuvable."); }
        if (r.semaine && !res.semaine) res.semaine = r.semaine;
        if (res.classes[r.classe]) warn.push(r.classe + " apparaît deux fois ; la dernière page est gardée.");
        res.classes[r.classe] = r.jours; res.pages[r.classe] = k + 1;
      });
      return res;
    });
  }
  root.extractEDT = extractEDT;
  if (typeof module !== "undefined" && module.exports) module.exports = extractEDT;
})(typeof window !== "undefined" ? window : globalThis);
