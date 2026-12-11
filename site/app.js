/* Veille et agenda · Vivre Mieux — interface
   Les données viennent de api.php (feuille Google + présences enregistrées sur le serveur). */
(function () {
  'use strict';

  // ---------- Outils ----------
  var JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  var JC = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
  var MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  var MC = ['JANV.', 'FÉVR.', 'MARS', 'AVR.', 'MAI', 'JUIN', 'JUIL.', 'AOÛT', 'SEPT.', 'OCT.', 'NOV.', 'DÉC.'];

  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function lien(url, txt) { var a = el('a', '', txt); if (/^https?:\/\//.test(url || '')) { a.href = url; a.target = '_blank'; a.rel = 'noopener'; } return a; }
  function cle(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function dDe(k) { var p = k.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function ajout(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function lundi(d) { return ajout(d, -((d.getDay() + 6) % 7)); }
  function hFmt(h) { return h ? h.replace(':', 'H') : ''; }
  function courte(k) { var d = dDe(k); return d.getDate() + ' ' + MC[d.getMonth()]; }
  function norm(t) { return (t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }

  var AUJ = cle(new Date());

  // Types d'événements : couleur et rangement
  // Couleurs reprises de l'agenda Gmail « Agenda élu.e.s mairie Vivre Mieux »
  // c = couleur, f = fond de la carte, h = heure (si la couleur est claire), k = texte de l'étiquette
  var GLYCINE = { c: '#b39ddb', f: '#f6f2fc', h: '#6a4fa3', k: '#2e1f55', g: 'groupe' };
  var FLAMANT = { c: '#e67c73', f: '#fdf3f2', h: '#c2554b', g: 'quartier' };
  var MYRTILLE = { c: '#3f51b5', f: '#f1f3fb', g: 'proto' };
  var PAON = { c: '#039be5', f: '#eef8fd', h: '#0277bd', g: 'proto' };
  var TYPES = {
    'Réunion de groupe': GLYCINE,
    'Protocole': MYRTILLE, 'Cérémonie': MYRTILLE, 'Inauguration': MYRTILLE,
    'Commission': PAON, 'Conseil municipal': PAON,
    'Réunion officielle': FLAMANT, 'Concertation': FLAMANT, 'Réunion publique': FLAMANT,
    'Association de quartier': { c: '#e08a1e', f: '#fff7ec', g: 'quartier' },
    'Vie associative': { c: '#e08a1e', f: '#fff7ec', g: 'quartier' },
    'Militant': { c: '#e00000', f: '#fff1f1', g: 'militant' },
    'Institutionnel': { c: '#56708a', f: '#fff', g: 'autre' },
    'Autre': { c: '#56708a', f: '#fff', g: 'autre' },
    'Culture': { c: '#a9874f', f: '#fffaf1', g: 'culture' },
    'Conférence': { c: '#0b8043', f: '#eef7f1', g: 'culture' },
    'Café-débat': { c: '#0b8043', f: '#eef7f1', g: 'culture' },
    'Mairie': { c: '#c9c9c9', f: '#fff', h: '#616161', k: '#333', g: 'mairie' },
    'Majorité': { c: '#5b4b8a', f: '#f8f6fc', g: 'majo' },
    'Laïcité': { c: '#0055a4', f: '#fff', h: '#0055a4', k: '#fff', g: 'proto', tri: true }
  };
  function typeDe(e) { return TYPES[e.type] ? e.type : 'Autre'; }
  var FILTRES = [['tout', 'Tout'], ['proto', 'Protocole et commissions'], ['quartier', 'Réunions de quartier'], ['militant', 'Militant'], ['culture', 'Culture et conférences'], ['mairie', 'Événements mairie']];

  // ---------- État ----------
  var D = { evenements: [], actus: [], quartiers: [], presences: {}, elus: [] };
  var vue = store('vm-vue') || 'jour';
  try { var vueLien = new URLSearchParams(location.search).get('vue'); if (/^(jour|agenda|quartiers|archives|sondage|recherche)$/.test(vueLien || '')) { vue = vueLien; store('vm-vue', vue); history.replaceState(null, '', location.pathname); } } catch (e) {}
  var filtre = 'tout';
  var jourChoisi = '';
  var monAgenda = false; // bouton rose « Agenda de … » : seulement mes présences
  var presElus = false; // bouton « Présences élus » : seulement les rendez-vous où au moins un·e élu·e est présent·e ou peut-être
  function aDesPresences(e) { var p = D.presences[e.id] || {}; return Object.keys(p).some(function (n) { return p[n]; }); }
  var moisCal = '';
  var moi = store('vm-moi') || '';
  var selQ = { s: store('vm-sec') || '', q: store('vm-q') || '' };
  var recherche = '';

  // ---------- Données ----------
  function charger(frais) {
    return fetch('api.php?a=data' + (frais ? '&frais=1' : ''), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
      if (d.erreur === 'code') { afficherCode(); return; }
      if (d.erreur && !d.evenements) { afficherErreur(d.erreur); return; }
      D = d; D.evenements = d.evenements || []; D.actus = d.actus || []; D.quartiers = d.quartiers || []; D.presences = d.presences || {};
      ajouterReunionsGroupe(); appliquerMasques(d.masques); signature = sigPresences();
      D.evenements.sort(function (a, b) { return (a.date + (a.heure || '99')).localeCompare(b.date + (b.heure || '99')); });
      remplirMoi(); rendre(); suiteNotif(); if (rafraichirListe) rafraichirListe(); rafraichirPresences();
    }).catch(function () { afficherErreur('reseau'); });
  }
  // Réunion de groupe : tous les lundis à 12h30, ajoutée automatiquement.
  // Une ligne « Réunion de groupe » dans la feuille à la même date la remplace (autre heure, lieu, « Annulée »…).
  function ajouterReunionsGroupe() {
    var deja = {};
    D.evenements.forEach(function (e) { if (e.type === 'Réunion de groupe') deja[e.date] = 1; deja[e.id] = 1; });
    for (var d = dDe('2026-10-05'), fin = ajout(new Date(), 70); d <= fin; d = ajout(d, 7)) {
      var k = cle(d); if (deja[k] || deja['rg' + k.replace(/-/g, '')]) continue;
      D.evenements.push({ id: 'rg' + k.replace(/-/g, ''), date: k, heure: '12:30', type: 'Réunion de groupe', titre: 'Réunion de groupe Vivre Mieux', lieu: '', details: '' });
    }
  }
  function rafraichirPresences() {
    fetch('api.php?a=pres&nom=' + encodeURIComponent(moi || ''), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
      if (!d.presences) return; D.presences = d.presences; majPresences();
      // un événement modifié par Hugo : on relit tout (sauf si une fenêtre est ouverte)
      if (d.corrections_v !== undefined && D.corrections_v !== undefined && d.corrections_v !== D.corrections_v && !document.querySelector('.modale:not([hidden]), .nt-pop')) { var y0 = window.scrollY; charger(true).then(function () { window.scrollTo(0, y0); }); return; }
      if (typeof d.chat_nonlus === 'number') majBadgeChat(d.chat_nonlus);
      // événements supprimés par Hugo : visibles par tous en moins de 20 secondes
      if (d.masques && d.masques.slice().sort().join(',') !== Object.keys(MASQUES).sort().join(',')) {
        var nouveaux = d.masques.filter(function (id) { return !MASQUES[id]; }), retablis = Object.keys(MASQUES).filter(function (id) { return d.masques.indexOf(id) < 0; });
        appliquerMasques(d.masques);
        if (retablis.length) { charger(true); return; } // un événement rétabli : on relit tout
        if (nouveaux.length && !document.querySelector('.modale:not([hidden]), .nt-pop')) { var y = window.scrollY; rendre(); window.scrollTo(0, y); }
      }
      if (d.notifs) {
        var avant = JSON.stringify(mesNotifs().map(function (x) { return x.id; }));
        D.notifs = d.notifs; D.notif_etat = d.notif_etat; majCloche();
        if (rafraichirListe && JSON.stringify(mesNotifs().map(function (x) { return x.id; })) !== avant) rafraichirListe();
      }
    }).catch(function () {});
  }
  function afficherErreur(code) {
    var v = document.getElementById('vue'); v.textContent = '';
    var msg = code === 'config' ? 'La plateforme attend son fichier de réglages sur le serveur (étape à faire par Hugo).'
      : code === 'feuille' ? 'La feuille Google n\'est pas lisible pour l\'instant (vérifier qu\'elle est partagée « toute personne disposant du lien »).'
      : 'Connexion impossible pour le moment. Réessayez dans un instant.';
    v.appendChild(el('p', 'vide', msg));
  }

  // ---------- Suppression d'un événement (Hugo) : masqué pour tout le monde ----------
  var MASQUES = {};
  function appliquerMasques(liste) {
    MASQUES = {}; (liste || []).forEach(function (id) { MASQUES[id] = 1; });
    D.evenements = (D.evenements || []).filter(function (e) { return !MASQUES[e.id]; });
  }
  function codeHugo() {
    var c = store('vm-code-envoi');
    if (!c) { c = prompt('Code d\'envoi (le même que pour les notifications) :') || ''; }
    return c;
  }
  function envoyerMasque(e, retablir) {
    var code = codeHugo(); if (!code) return Promise.reject(new Error('code'));
    return fetch('api.php', { method: 'POST', body: new URLSearchParams({ a: 'masquer', id: e.id, titre: e.titre || '', date: e.date || '', code: code, retablir: retablir ? '1' : '' }) })
      .then(function (r) { return r.json(); }).then(function (d) {
        if (d.erreur === 'code') { try { localStorage.removeItem('vm-code-envoi'); } catch (x) {} alert('Code incorrect.'); throw new Error('code'); }
        if (!d.ok) throw new Error('serveur');
        store('vm-code-envoi', code); return d;
      });
  }
  function btSuppr(e) {
    var b = el('button', 'bt-suppr', '✕'); b.type = 'button';
    b.title = 'Supprimer cet événement (pour tout le monde)'; b.setAttribute('aria-label', 'Supprimer « ' + e.titre + ' »');
    b.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (!confirm('Supprimer « ' + e.titre + ' » de l\'agenda, pour tous les élus ?')) return;
      envoyerMasque(e, false).then(function (d) {
        var gardes = D.evenements.slice(); appliquerMasques(d.masques);
        var m = document.querySelector('.modale.ev-detail-m'); if (m) m.remove();
        var y = window.scrollY; rendre(); window.scrollTo(0, y);
        toastAnnuler('« ' + e.titre + ' » supprimé', function () {
          envoyerMasque(e, true).then(function (d2) { MASQUES = {}; (d2.masques || []).forEach(function (id) { MASQUES[id] = 1; }); D.evenements = gardes.filter(function (x) { return !MASQUES[x.id]; }); var y2 = window.scrollY; rendre(); window.scrollTo(0, y2); }).catch(function () {});
        });
      }).catch(function (x) { if (x.message !== 'code') alert('La suppression n\'a pas marché. Réessayez.'); });
    });
    return b;
  }
  function toastAnnuler(txt, annuler) {
    var old = document.querySelector('.toast-annuler'); if (old) old.remove();
    var t = el('div', 'toast-annuler'); t.setAttribute('role', 'status'); t.appendChild(el('span', '', txt));
    var b = el('button', '', 'Annuler'); b.type = 'button'; b.addEventListener('click', function () { t.remove(); annuler(); }); t.appendChild(b);
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 8000);
  }

  // ---------- Qui coche ----------
  function remplirMoi() {
    var s = document.getElementById('moi'); s.textContent = '';
    var o0 = el('option', '', '— choisir —'); o0.value = ''; s.appendChild(o0);
    (D.elus || []).forEach(function (n) { var o = el('option', '', n); o.value = n; if (n === moi) o.selected = true; s.appendChild(o); });
    majCompte();
    if (!moi) ouvrirChoix();
  }
  // Rond « mon compte » : prénom de la personne ; clignote tant qu'aucun prénom n'est choisi
  function majCompte() {
    var b = document.getElementById('compte'); if (!b) return;
    var p = moi ? moi.replace(/ \(collaborateur\)$/, '').split(' ')[0] : '';
    // prénom court en entier ; prénom long (François, Anne-Sophie…) en initiales pour tenir dans le rond
    var aff = p.length <= 6 ? p : p.split('-').map(function (x) { return x.charAt(0); }).join('');
    b.textContent = aff || '?'; b.classList.toggle('clignote', !p); b.classList.toggle('long', aff.length > 4); b.classList.toggle('initiales', aff.length < 3 && !!p);
    b.setAttribute('aria-label', p ? 'Mon compte : ' + moi.replace(' (collaborateur)', '') + ' (changer)' : 'Choisir mon prénom');
    b.title = p ? moi.replace(' (collaborateur)', '') + ' · toucher pour changer' : 'Choisissez votre prénom';
  }
  document.getElementById('compte').addEventListener('click', function () { ouvrirChoix(); });
  function ouvrirChoix() {
    var m = document.getElementById('choix-nom'), l = document.getElementById('choix-liste'); l.textContent = '';
    (D.elus || []).forEach(function (n) {
      var b = el('button', '', n); b.type = 'button';
      b.addEventListener('click', function () { choisirMoi(n); m.hidden = true; });
      l.appendChild(b);
    });
    var plus = el('button', '', 'Plus tard'); plus.type = 'button'; plus.style.color = '#5b6a61';
    plus.addEventListener('click', function () { m.hidden = true; }); l.appendChild(plus);
    m.hidden = false;
  }
  function choisirMoi(n) { moi = n; store('vm-moi', n); document.getElementById('moi').value = n; majCompte(); majPresences(); rendre(); }
  document.getElementById('moi').addEventListener('change', function (e) { moi = e.target.value; store('vm-moi', moi); majCompte(); majPresences(); rendre(); }); // le bouton « Agenda de … » suit la personne choisie

  // ---------- Présences ----------
  var COURT = function (n) { var p = n.replace(' (collaborateur)', '').split(' '); return p.length > 1 ? p[0].charAt(0) + '. ' + p.slice(1).join(' ') : n; };
  function blocPresence(id) {
    var w = el('div', 'pres'); w.setAttribute('data-id', id);
    [['present', 'Présent·e'], ['peut', 'Peut-être']].forEach(function (v) {
      var b = el('button', 'pb' + (v[0] === 'peut' ? ' peut' : ''), v[1]); b.type = 'button'; b.setAttribute('data-s', v[0]);
      b.addEventListener('click', function (ev) { ev.stopPropagation(); cocher(id, v[0], w); });
      w.appendChild(b);
    });
    var g = el('button', 'pb-autre', '✎ Cocher pour un·e élu·e'); g.type = 'button';
    g.addEventListener('click', function (ev) { ev.stopPropagation(); ouvrirGestion(id, w); });
    w.appendChild(g);
    w.appendChild(el('span', 'qui'));
    peindrePresence(w);
    return w;
  }
  function peindrePresence(w) {
    var id = w.getAttribute('data-id'), p = D.presences[id] || {}, mien = moi ? p[moi] : '';
    w.querySelectorAll('.pb').forEach(function (b) {
      var on = b.getAttribute('data-s') === mien; b.classList.toggle('on', on);
      b.textContent = (on ? '✓ ' : '') + (b.getAttribute('data-s') === 'peut' ? 'Peut-être' : 'Présent·e');
    });
    var pr = [], pe = [];
    Object.keys(p).forEach(function (n) { if (p[n] === 'present') pr.push(COURT(n)); else if (p[n] === 'peut') pe.push(COURT(n)); });
    var q = w.querySelector('.qui'); q.textContent = '';
    if (pr.length) q.appendChild(document.createTextNode('Présent·es : ' + pr.join(', ')));
    if (pe.length) { if (pr.length) q.appendChild(document.createTextNode(' · ')); q.appendChild(el('i', '', 'Peut-être : ' + pe.join(', '))); }
    q.hidden = !(pr.length || pe.length);
  }
  function majPresences() { document.querySelectorAll('.pres').forEach(peindrePresence); verifierRangement(); }
  function cocher(id, s, w) {
    if (!moi) { ouvrirChoix(); return; }
    cocherPour(id, moi, s);
  }
  // Coche (ou décoche si on reclique) la présence de « nom » sur l'événement « id »
  function cocherPour(id, nom, s, apres) {
    var actuel = (D.presences[id] || {})[nom], nouveau = actuel === s ? '' : s;
    // affichage immédiat, puis enregistrement
    D.presences[id] = D.presences[id] || {}; if (nouveau) D.presences[id][nom] = nouveau; else delete D.presences[id][nom];
    majPresences(); if (apres) apres();
    var corps = new URLSearchParams({ a: 'pres', id: id, nom: nom, statut: nouveau });
    fetch('api.php', { method: 'POST', body: corps }).then(function (r) { return r.json(); }).then(function (d) {
      if (d.presences) { D.presences = d.presences; majPresences(); if (apres) apres(); }
      else alert('La présence n\'a pas pu être enregistrée. Réessayez.');
    }).catch(function () { alert('Pas de connexion : la présence n\'a pas été enregistrée.'); });
  }

  // Fenêtre « Cocher pour un·e élu·e » : tous les noms, un clic par personne
  function ouvrirGestion(id, w) {
    var ev = D.evenements.filter(function (e) { return e.id === id; })[0];
    var m = el('div', 'modale'), bx = el('div', 'modale-boite gestion'); bx.setAttribute('role', 'dialog');
    bx.appendChild(el('h2', '', 'Présences'));
    if (ev) bx.appendChild(el('p', '', (ev.heure ? hFmt(ev.heure) + ' · ' : '') + courte(ev.date) + ' · ' + ev.titre));
    var liste = el('div', 'gest-liste'); bx.appendChild(liste);
    function peindre() {
      liste.textContent = ''; var p = D.presences[id] || {};
      (D.elus || []).forEach(function (n) {
        var ligne = el('div', 'gest-ligne'); ligne.appendChild(el('span', 'gest-nom', n.replace(' (collaborateur)', '')));
        [['present', 'Présent·e'], ['peut', 'Peut-être']].forEach(function (v) {
          var on = p[n] === v[0];
          var b = el('button', 'pb' + (v[0] === 'peut' ? ' peut' : '') + (on ? ' on' : ''), (on ? '✓ ' : '') + v[1]); b.type = 'button';
          b.addEventListener('click', function () { cocherPour(id, n, v[0], peindre); });
          ligne.appendChild(b);
        });
        liste.appendChild(ligne);
      });
    }
    peindre();
    var f = el('button', 'gest-fermer', 'Fermer'); f.type = 'button';
    f.addEventListener('click', function () { m.remove(); verifierRangement(); }); bx.appendChild(f);
    m.addEventListener('click', function (e) { if (e.target === m) { m.remove(); verifierRangement(); } });
    m.appendChild(bx); document.body.appendChild(m);
  }

  // ---------- Cartes ----------
  // Petit bouton « copier » discret (deux feuilles superposées)
  var ICO_COPIE = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><rect x="5" y="5" width="8.5" height="9" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M3.5 10.5h-.3A1.4 1.4 0 0 1 1.8 9.1V3.2A1.4 1.4 0 0 1 3.2 1.8h5.9a1.4 1.4 0 0 1 1.4 1.4v.3" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';
  function texteEv(e, avecJour) {
    var d = dDe(e.date), l = [];
    l.push((avecJour ? JOURS[d.getDay()] + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()] + (e.heure ? ' · ' : '') : '') + (e.heure ? e.heure.replace(':', 'h') : '') + ((avecJour || e.heure) ? ' · ' : '') + e.titre);
    if (e.lieu || e.quartier) l.push('📍 ' + (e.lieu || '') + (e.quartier ? (e.lieu ? ' (' + e.quartier + ')' : e.quartier) : ''));
    if (e.details) l.push(e.details);
    if (e.lien) l.push('🔗 ' + e.lien);
    return l.join('\n');
  }
  function btCopie(getTexte, titre) {
    var b = el('button', 'bt-copie'); b.type = 'button'; b.title = titre || 'Copier'; b.setAttribute('aria-label', titre || 'Copier'); b.innerHTML = ICO_COPIE;
    b.addEventListener('click', function (ev) {
      ev.stopPropagation(); var t = getTexte();
      function ok() { b.classList.add('ok'); b.textContent = '✓'; setTimeout(function () { b.classList.remove('ok'); b.innerHTML = ICO_COPIE; }, 1300); }
      (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(ok).catch(function () { var ta = el('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); ok(); } catch (x) {} ta.remove(); });
    });
    return b;
  }
  // ---------- Ajouter à mon agenda (Google, Outlook, Apple) ----------
  function bornes(e) { // début et fin (1h30 par défaut), ou journée entière
    if (!e.heure) { var f = ajout(dDe(e.date_fin || e.date), 1); return { jour: true, d: e.date.replace(/-/g, ''), f: cle(f).replace(/-/g, ''), di: e.date, fi: cle(f) }; }
    var p = e.date.split('-'), h = e.heure.split(':'), deb = new Date(+p[0], +p[1] - 1, +p[2], +h[0], +h[1]), fin = new Date(deb.getTime() + 90 * 60000);
    function c(x) { return cle(x).replace(/-/g, '') + 'T' + ('0' + x.getHours()).slice(-2) + ('0' + x.getMinutes()).slice(-2) + '00'; }
    function iso(x) { return cle(x) + 'T' + ('0' + x.getHours()).slice(-2) + ':' + ('0' + x.getMinutes()).slice(-2) + ':00'; }
    return { jour: false, d: c(deb), f: c(fin), di: iso(deb), fi: iso(fin) };
  }
  function lieuDe(e) { return (e.lieu || '') + (e.quartier ? (e.lieu ? ' (' + e.quartier + ')' : e.quartier) : ''); }
  function descDe(e) { return [e.details || '', e.lien || ''].filter(Boolean).join('\n'); }
  function lienGoogle(e) {
    var b = bornes(e);
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(e.titre) + '&dates=' + b.d + '/' + b.f + '&ctz=Europe/Paris&location=' + encodeURIComponent(lieuDe(e)) + '&details=' + encodeURIComponent(descDe(e));
  }
  function lienOutlook(e) {
    var b = bornes(e);
    return 'https://outlook.office.com/calendar/0/action/compose?subject=' + encodeURIComponent(e.titre) + '&startdt=' + b.di + '&enddt=' + b.fi + (b.jour ? '&allday=true' : '') + '&location=' + encodeURIComponent(lieuDe(e)) + '&body=' + encodeURIComponent(descDe(e));
  }
  function choixAgenda(titre, sousTitre, choix, note) {
    var m = el('div', 'modale'), bx = el('div', 'modale-boite gestion choix-ag'); bx.setAttribute('role', 'dialog');
    bx.appendChild(el('h2', '', titre)); if (sousTitre) bx.appendChild(el('p', '', sousTitre));
    choix.forEach(function (c) {
      var a = el('a', 'bt-ag', c[0]); a.href = c[1]; if (/^https/.test(c[1])) { a.target = '_blank'; a.rel = 'noopener'; }
      if (c[2]) a.appendChild(el('small', '', c[2]));
      a.addEventListener('click', function () { setTimeout(function () { m.remove(); }, 300); }); bx.appendChild(a);
    });
    if (note) bx.appendChild(note);
    var f = el('button', 'gest-fermer', 'Fermer'); f.type = 'button'; f.addEventListener('click', function () { m.remove(); }); bx.appendChild(f);
    m.addEventListener('click', function (x) { if (x.target === m) m.remove(); });
    m.appendChild(bx); document.body.appendChild(m);
  }
  function ouvrirAjoutAgenda(e) {
    choixAgenda('Ajouter à mon agenda', (e.heure ? hFmt(e.heure) + ' · ' : '') + courte(e.date) + ' · ' + e.titre, [
      ['Google Agenda', lienGoogle(e)],
      ['Outlook', lienOutlook(e), 'agenda Microsoft (mairie, pro)'],
      ['Apple ou autre agenda', 'api.php?a=ics&id=' + encodeURIComponent(e.id), 'iPhone, Mac, Outlook sur PC… (fichier .ics)']
    ]);
  }
  function lienAbonnement(nom, https) {
    var u = new URL('api.php?a=agenda&qui=' + encodeURIComponent(nom) + '&k=' + ((D.cles_agenda || {})[nom] || ''), location.href).href;
    return https ? u : u.replace(/^https?:/, 'webcal:');
  }
  function ouvrirAbonnement(nom) {
    var https = lienAbonnement(nom, true), web = lienAbonnement(nom, false);
    var note = el('div', 'ab-note');
    note.appendChild(el('p', '', 'Une seule fois : vos rendez-vous cochés « Présent·e » (et « Peut-être », marqués ❔) apparaîtront ensuite tout seuls dans votre agenda, et se mettront à jour.'));
    note.appendChild(el('p', '', 'Délai de mise à jour : environ 1 h sur iPhone et Outlook, jusqu\'à 12 h sur Google Agenda.'));
    var cp = el('button', 'bt-ps', '📋 Copier le lien (autre agenda)'); cp.type = 'button';
    cp.addEventListener('click', function () { (navigator.clipboard ? navigator.clipboard.writeText(https) : Promise.reject()).then(function () { cp.textContent = '✓ Lien copié'; }).catch(function () { prompt('Copiez ce lien :', https); }); });
    note.appendChild(cp);
    note.appendChild(el('p', 'ab-perso', 'Ce lien est personnel : ne le partagez pas.'));
    choixAgenda('Ajouter à mon agenda', 'Les rendez-vous de ' + nomLong(nom) + ', mis à jour automatiquement', [
      ['Google Agenda', 'https://calendar.google.com/calendar/r?cid=' + encodeURIComponent(web), 'sur ordinateur de préférence'],
      ['iPhone, iPad, Mac', web, 'appuyez puis « S\'abonner »'],
      ['Outlook', 'https://outlook.office.com/calendar/0/addfromweb?url=' + encodeURIComponent(https) + '&name=' + encodeURIComponent('Vivre Mieux'), 'agenda Microsoft (mairie, pro)']
    ], note);
  }

  function carteEv(e, avecDate) {
    var t = TYPES[typeDe(e)], c = el('div', 'ev' + (e.important === 'oui' ? ' cle' : '') + (t.tri ? ' tricolore' : ''));
    c.style.setProperty('--c', t.c); c.style.setProperty('--f', t.f); if (t.h) c.style.setProperty('--h', t.h); if (t.k) c.style.setProperty('--k', t.k);
    if (/^#[0-9a-f]{6}$/i.test(e.couleur || '')) { c.style.setProperty('--c', e.couleur); c.style.setProperty('--f', e.couleur + '14'); c.style.setProperty('--h', e.couleur); c.style.setProperty('--k', '#fff'); }
    var h = el('div', 'haut');
    if (avecDate) h.appendChild(el('span', 'h', courte(e.date)));
    if (e.heure) h.appendChild(el('span', 'h', hFmt(e.heure)));
    h.appendChild(el('span', 'tag', e.type === 'Laïcité' ? 'Semaines de la laïcité' : (e.type || 'Autre')));
    if (e.important === 'oui') h.appendChild(el('span', 'imp', 'IMPORTANT'));
    var ti = el('div', 't'); if (e.lien) ti.appendChild(lien(e.lien, e.titre)); else ti.textContent = e.titre;
    h.appendChild(ti); c.appendChild(h);
    if (e.quartier) c.appendChild(el('span', 'qp', e.quartier));
    if (e.qui) c.appendChild(el('div', 'l', e.qui));
    if (e.lieu) c.appendChild(el('div', 'l', '→ ' + e.lieu + (e.date_fin && e.date_fin !== e.date ? ' · jusqu\'au ' + courte(e.date_fin) : '')));
    if (e.details) c.appendChild(el('div', 'd', e.details));
    if (e.photo === 'oui') {
      var ph = el('button', 'ev-photo'); ph.type = 'button'; ph.title = 'Voir la photo';
      var mi = el('img'); mi.src = 'api.php?a=photo&id=' + e.id; mi.alt = 'Photo jointe'; mi.loading = 'lazy'; ph.appendChild(mi);
      ph.addEventListener('click', function (ev) { ev.stopPropagation(); voirPhoto(e); }); c.appendChild(ph);
    }
    if (e.ajoute === 'oui') {
      var pa = el('div', 'par-qui', 'ajouté par ' + COURT(e.auteur || ''));
      if (moi && (moi === e.auteur || /collaborateur/.test(moi))) {
        var bm = el('button', 'lien-discret', 'modifier'); bm.type = 'button'; bm.addEventListener('click', function (ev) { ev.stopPropagation(); ouvrirAjout(e); });
        var bs = el('button', 'lien-discret', 'supprimer'); bs.type = 'button'; bs.addEventListener('click', function (ev) { ev.stopPropagation(); supprimerAjout(e); });
        pa.appendChild(document.createTextNode(' · ')); pa.appendChild(bm); pa.appendChild(document.createTextNode(' · ')); pa.appendChild(bs);
      }
      c.appendChild(pa);
    } else if (estHugo()) { // Hugo : modifier n'importe quel événement (horaire, titre, lieu…)
      var pm = el('div', 'par-qui modif-hugo');
      if (e.corrige === 'oui') pm.appendChild(document.createTextNode('✎ modifié dans l\'appli · '));
      var bm2 = el('button', 'lien-discret', e.corrige === 'oui' ? 'modifier encore' : '✎ modifier'); bm2.type = 'button';
      bm2.addEventListener('click', function (ev) { ev.stopPropagation(); ouvrirAjout(e, true); }); pm.appendChild(bm2);
      if (e.corrige === 'oui') {
        var bo = el('button', 'lien-discret', 'revenir à l\'original'); bo.type = 'button';
        bo.addEventListener('click', function (ev) { ev.stopPropagation(); revenirOriginal(e); });
        pm.appendChild(document.createTextNode(' · ')); pm.appendChild(bo);
      }
      c.appendChild(pm);
    }
    if (t.g !== 'majo') c.appendChild(blocPresence(e.id));
    c.appendChild(btCopie(function () { return texteEv(e, true); }, 'Copier cet événement'));
    if (t.g !== 'majo') { c.classList.add('avec-partage'); c.appendChild(btPartageEv(e)); }
    if (estHugo()) { c.classList.add('avec-notif', 'avec-suppr'); c.appendChild(btNotif(function () { return notifDeEv(e); })); c.appendChild(btSuppr(e)); }
    if (t.g !== 'majo') { // icône « ajouter à mon agenda » sur chaque événement (copie ponctuelle)
      var ba = el('button', 'bt-copie bt-cal-ev'); ba.type = 'button'; ba.title = 'Ajouter à mon agenda'; ba.setAttribute('aria-label', 'Ajouter à mon agenda');
      ba.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="1.8" y="2.8" width="12.4" height="11.4" rx="1.8" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M1.8 6.3h12.4M5 1.3v3M11 1.3v3M8 8.3v4M6 10.3h4" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';
      ba.addEventListener('click', function (ev) { ev.stopPropagation(); ouvrirAjoutAgenda(e); }); c.appendChild(ba);
    }
    return c;
  }
  // Le média se lit d'abord dans la source (« La Dépêche (reprise otoulouse.net) » → ladepeche.fr), sinon dans le lien
  function mediaDomaine(a) {
    var s = (a.source || '').toLowerCase();
    var M = [[/d[ée]p[êe]che/, 'ladepeche.fr'], [/ici occitanie|france bleu|\bici\b/, 'ici.fr'], [/journal toulousain/, 'lejournaltoulousain.fr'],
      [/france ?3/, 'france3-regions.franceinfo.fr'], [/actu toulouse|actu\.fr|^actu\b/, 'actu.fr'], [/m[ée]diacit[ée]s/, 'mediacites.fr'], [/evous/, 'toulouse.evous.fr']];
    for (var i = 0; i < M.length; i++) { if (M[i][0].test(s)) return M[i][1]; }
    return ((/^https?:\/\/([^\/?#]+)/i.exec(a.lien || '') || [])[1] || '').toLowerCase().replace(/^www\./, '');
  }
  function carteActu(a) {
    var c = el('div', 'actu');
    if (a.quartier) c.appendChild(el('span', 'q', a.quartier));
    var t = el('b', 'actu-titre');
    var dom = mediaDomaine(a);
    if (dom) {
      var ic = document.createElement('img'); ic.className = 'logo-media'; ic.alt = ''; ic.loading = 'lazy'; ic.width = 20; ic.height = 20;
      var LOGOS_LOCAUX = { 'ici.fr': 'medias/ici.png' }; // logos fournis par Hugo
      if (LOGOS_LOCAUX[dom]) { ic.className += ' large'; ic.removeAttribute('width'); }
      ic.src = LOGOS_LOCAUX[dom] || ('api.php?a=logo&d=' + encodeURIComponent(dom)); ic.title = a.source ? a.source.split(',')[0] : dom;
      ic.onerror = function () { ic.remove(); };
      t.appendChild(ic);
    }
    t.appendChild(document.createTextNode(a.titre)); c.appendChild(t);
    if (a.texte) c.appendChild(el('p', '', a.texte));
    if (a.source || a.lien) { var s = el('span', 'src'); if (a.lien) s.appendChild(lien(a.lien, a.source || 'Source')); else s.textContent = a.source; c.appendChild(s); }
    c.classList.add('avec-partage'); c.appendChild(btPartageActu(a));
    if (estHugo()) { c.classList.add('avec-notif'); c.appendChild(btNotif(function () { return notifDeTexte(a, '📰 '); })); }
    return c;
  }
  // Solution de secours sans IA : Google Actualités, 7 derniers jours
  function lienNews(q) {
    var p = el('p', 'nb'); var a = lien('https://news.google.com/search?hl=fr&gl=FR&ceid=FR:fr&q=' + encodeURIComponent('"' + q + '" Toulouse when:7d'), '→ Ouvrir Google Actualités sur « ' + q + ' » (7 derniers jours)');
    p.appendChild(a); return p;
  }
  // Expressions exactes pour chercher un quartier dans la presse sans homonymes :
  // « quartier des Chalets », « quartier Les Chalets », « aux Chalets »…
  function expressionsQuartier(q) {
    var m, x = [];
    if ((m = /^Les (.+)$/.exec(q))) x = ['quartier des ' + m[1], 'quartier ' + q, 'aux ' + m[1]];
    else if ((m = /^Le (.+)$/.exec(q))) x = ['quartier du ' + m[1], 'quartier ' + q, 'au ' + m[1]];
    else if ((m = /^La (.+)$/.exec(q))) x = ['quartier de la ' + m[1], 'quartier ' + q, 'à la ' + m[1]];
    else if (/s$/.test(q) && !/^(Saint|Sainte|Croix|Pont|Côte|Route|Château) /.test(q) && q.indexOf('-') < 0) x = ['quartier des ' + q, 'quartier ' + q, 'aux ' + q];
    else if (/^[AEÉIOUH]/.test(q)) x = ['quartier ' + q, 'quartier d\'' + q, 'à ' + q + ' à Toulouse'];
    else x = ['quartier ' + q, 'quartier de ' + q, 'à ' + q + ' à Toulouse'];
    return x;
  }
  function chercherPresse(q, res, bt) {
    bt.disabled = true; res.textContent = ''; res.appendChild(el('p', 'nb', 'Recherche en cours… (jusqu\'à 30 secondes)'));
    fetch('api.php?a=presse&q=' + encodeURIComponent(q), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
      bt.disabled = false; res.textContent = '';
      if (d.erreur) {
        var m = { cle: 'La recherche n\'est pas encore activée : il manque la clé Gemini sur le serveur (étape à faire par Hugo).', plafond: 'Nombre maximal de recherches atteint pour aujourd\'hui. Réessayez demain.', quota: 'Le quota gratuit de Gemini est atteint pour aujourd\'hui. Réessayez demain.' }[d.erreur] || 'La recherche n\'a pas abouti. Réessayez dans un instant.';
        res.appendChild(el('p', 'nb', m)); if (d.detail || d.code) res.appendChild(el('p', 'nb', 'Détail technique : ' + (d.code ? 'code ' + d.code + ' · ' : '') + (d.detail || '')));
        res.appendChild(lienNews(q)); return;
      }
      var t = el('div', 'nb', 'Recherche du ' + new Date(d.le).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) + ' · articles trouvés par Gemini, à vérifier en ouvrant les liens'); res.appendChild(t);
      if (!d.articles.length) res.appendChild(el('p', 'vide', d.brut || 'Aucun article trouvé sur ce quartier ces 7 derniers jours.'));
      d.articles.forEach(function (x) {
        var c = el('div', 'item');
        var l1 = el('div'); l1.appendChild(el('span', 'dt', courte(x.date))); l1.appendChild(el('span', 'q', x.media)); if (x.date === AUJ) l1.appendChild(el('span', 'av', 'AUJOURD\'HUI')); c.appendChild(l1);
        var b = el('b'); if (x.lien) b.appendChild(lien(x.lien, x.titre)); else b.textContent = x.titre; c.appendChild(b);
        if (x.resume) c.appendChild(el('p', '', x.resume));
        res.appendChild(c);
      });
      if (d.sources && d.sources.length) {
        var s = el('details', 'mini mini-sect'); s.appendChild(el('summary', '', 'Pages consultées par la recherche · ' + d.sources.length));
        d.sources.forEach(function (x) { var p = el('div', 'src'); p.appendChild(lien(x.lien, x.titre)); s.appendChild(p); });
        res.appendChild(s);
      }
    }).catch(function () { bt.disabled = false; res.textContent = ''; res.appendChild(el('p', 'nb', 'Connexion impossible pour le moment.')); });
  }
  function carteItem(it, cat) {
    var c = el('div', 'item');
    var l1 = el('div'); l1.appendChild(el('span', 'dt', courte(it.date) + (it.heure ? ' · ' + hFmt(it.heure) : '')));
    if (it.quartier) l1.appendChild(el('span', 'q', it.quartier));
    if (cat === 'Association' && it.date >= AUJ) l1.appendChild(el('span', 'av', 'À VENIR'));
    c.appendChild(l1);
    c.appendChild(el('b', '', it.titre));
    if (it.texte) c.appendChild(el('p', '', it.texte));
    if (it.source || it.lien) { var s = el('span', 'src'); if (it.lien) s.appendChild(lien(it.lien, it.source || 'Source')); else s.textContent = it.source; c.appendChild(s); }
    if (estHugo()) { c.classList.add('avec-notif'); c.appendChild(btNotif(function () { return notifDeTexte(it, '📍 '); })); }
    return c;
  }

  // ---------- Vue : Aujourd'hui ----------
  function vueJour(v) {
    var dates = D.actus.map(function (a) { return a.date; }).filter(function (d) { return d <= AUJ; }).sort();
    var der = dates.length ? dates[dates.length - 1] : '';
    var b = el('section', 'bloc'); var h = el('h2', 'h2 rouge', 'Actualités du jour');
    if (der) h.appendChild(el('small', '', JC[dDe(der).getDay()] + ' ' + dDe(der).getDate() + ' ' + MOIS[dDe(der).getMonth()])); b.appendChild(h);
    var du = D.actus.filter(function (a) { return a.date === der; });
    var loc = du.filter(function (a) { return a.niveau === 'Toulouse' || !a.niveau; });
    if (!du.length) b.appendChild(el('p', 'vide', 'Pas encore d\'actualités aujourd\'hui.'));
    var ag = el('div', 'actu-g'); loc.forEach(function (a) { ag.appendChild(carteActu(a)); }); b.appendChild(ag);
    [['France', 'r-france'], ['Europe', 'r-europe'], ['Monde', 'r-monde'], ['Facebook', 'r-facebook']].forEach(function (n) {
      var its = du.filter(function (a) { return a.niveau === n[0]; }); if (!its.length) return;
      var d = el('details', 'repli ' + n[1]); d.appendChild(el('summary', '', n[0] === 'Facebook' ? 'Groupes de quartier' : n[0]));
      its.forEach(function (a) { d.appendChild(carteActu(a)); }); b.appendChild(d);
    });
    v.appendChild(b);
  }
  function enCours(e, k) { return e.date === k || (e.date_fin && e.date < k && e.date_fin >= k); }

  // ---------- Vue : Agenda ----------
  // Petit calendrier mensuel : un point sous les jours qui ont des rendez-vous
  function dessinerCal(pop, mois) {
    var base = mois ? dDe(mois + '-01') : new Date(); base = new Date(base.getFullYear(), base.getMonth(), 1);
    moisCal = cle(base).slice(0, 7);
    pop.textContent = '';
    var tete = el('div', 'cal-tete');
    var prec = el('button', 'cal-nav', '◀'); prec.type = 'button'; prec.setAttribute('aria-label', 'Mois précédent');
    var suiv = el('button', 'cal-nav', '▶'); suiv.type = 'button'; suiv.setAttribute('aria-label', 'Mois suivant');
    prec.addEventListener('click', function (e) { e.stopPropagation(); dessinerCal(pop, cle(new Date(base.getFullYear(), base.getMonth() - 1, 1)).slice(0, 7)); });
    suiv.addEventListener('click', function (e) { e.stopPropagation(); dessinerCal(pop, cle(new Date(base.getFullYear(), base.getMonth() + 1, 1)).slice(0, 7)); });
    tete.appendChild(prec); tete.appendChild(el('b', '', MOIS[base.getMonth()] + ' ' + base.getFullYear())); tete.appendChild(suiv);
    pop.appendChild(tete);
    var g = el('div', 'cal-grille');
    ['lu', 'ma', 'me', 'je', 've', 'sa', 'di'].forEach(function (x) { g.appendChild(el('span', 'cal-j', x)); });
    var d = lundi(base);
    for (var i = 0; i < 42; i++) {
      var k = cle(d), dans = d.getMonth() === base.getMonth();
      if (!dans && i >= 35) break;
      var nb = D.evenements.filter(function (e) { return enCours(e, k) && TYPES[typeDe(e)].g !== 'majo'; }).length;
      var b = el('button', 'cal-d' + (dans ? '' : ' hors') + (k === AUJ ? ' auj' : '') + (k === jourChoisi ? ' choisi' : '') + (nb ? ' a' : ''), String(d.getDate())); b.type = 'button';
      if (nb) b.title = nb + ' rendez-vous';
      (function (k) { b.addEventListener('click', function (e) { e.stopPropagation(); jourChoisi = k; rendre(); window.scrollTo(0, 0); }); })(k);
      g.appendChild(b); d = ajout(d, 1);
    }
    pop.appendChild(g);
  }
  document.addEventListener('click', function (e) { var p = document.querySelector('.cal-pop'); if (p && !p.hidden && !p.contains(e.target)) p.hidden = true; });

  // ---------- Fenêtre « Présences de la semaine » (vision des déplacements + partage) ----------
  function nomLong(n) { return n.replace(' (collaborateur)', ''); }
  function evsAvecPresences(lundiK, qui) {
    var fin = cle(ajout(dDe(lundiK), 6));
    return D.evenements.filter(function (e) { return e.date >= lundiK && e.date <= fin && (qui ? !!(D.presences[e.id] || {})[qui] : aPresence(e)); })
      .sort(function (a, b) { return (a.date + (a.heure || '99')).localeCompare(b.date + (b.heure || '99')); });
  }
  function texteSemaine(lundiK, pourMilitants, qui) {
    var lu = dDe(lundiK), di = ajout(lu, 6);
    var lignes = [qui ? '📅 Agenda de ' + nomLong(qui) + ' (Vivre Mieux)' : '📅 Présences des élu·es Vivre Mieux', 'Semaine du ' + lu.getDate() + (lu.getMonth() !== di.getMonth() ? ' ' + MOIS[lu.getMonth()] : '') + ' au ' + di.getDate() + ' ' + MOIS[di.getMonth()] + ' ' + di.getFullYear(), ''];
    var jourCourant = '', n = 0;
    evsAvecPresences(lundiK, qui).forEach(function (e) {
      if (pourMilitants && e.type === 'Réunion de groupe') return; // réunion interne : pas diffusée
      var p = D.presences[e.id] || {}, pr = [], pe = [];
      Object.keys(p).forEach(function (x) { if (qui && x !== qui) return; if (pourMilitants && !qui && /collaborateur/.test(x)) return; if (p[x] === 'present') pr.push(nomLong(x)); else if (p[x] === 'peut') pe.push(nomLong(x)); });
      if (!pr.length && !pe.length) return;
      if (e.date !== jourCourant) { jourCourant = e.date; var d = dDe(e.date); lignes.push((n ? '\n' : '') + JOURS[d.getDay()].toUpperCase() + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()].toUpperCase()); }
      n++;
      lignes.push('• ' + (e.heure ? e.heure.replace(':', 'h') + ' · ' : '') + e.titre);
      if (e.lieu) lignes.push('  📍 ' + e.lieu + (e.quartier ? ' (' + e.quartier + ')' : ''));
      if (pr.length) lignes.push('  ✅ ' + pr.join(', '));
      if (pe.length) lignes.push('  ❔ à confirmer : ' + pe.join(', '));
      if (e.lien && pourMilitants) lignes.push('  🔗 ' + e.lien);
    });
    if (!n) lignes.push('Aucune présence notée pour l\'instant.');
    return lignes.join('\n');
  }
  function ouvrirPresencesSemaine(lundiK) {
    var qui = '';
    var m = el('div', 'modale'), bx = el('div', 'modale-boite gestion pres-sem'); bx.setAttribute('role', 'dialog');
    m.appendChild(bx); document.body.appendChild(m);
    function fermer() { m.remove(); }
    m.addEventListener('click', function (e) { if (e.target === m) fermer(); });
    function peindre() {
      bx.textContent = '';
      var lu = dDe(lundiK), di = ajout(lu, 6);
      bx.appendChild(el('h2', '', 'Présences de la semaine'));
      var nav = el('div', 'ps-nav');
      var pr = el('button', 'cal-nav', '◀'); pr.type = 'button'; pr.setAttribute('aria-label', 'Semaine précédente');
      var sv = el('button', 'cal-nav', '▶'); sv.type = 'button'; sv.setAttribute('aria-label', 'Semaine suivante');
      pr.addEventListener('click', function () { lundiK = cle(ajout(dDe(lundiK), -7)); peindre(); });
      sv.addEventListener('click', function () { lundiK = cle(ajout(dDe(lundiK), 7)); peindre(); });
      nav.appendChild(pr); nav.appendChild(el('b', '', 'du ' + lu.getDate() + ' ' + MC[lu.getMonth()] + ' au ' + di.getDate() + ' ' + MC[di.getMonth()])); nav.appendChild(sv);
      bx.appendChild(nav);
      // Filtre : tout le monde ou une personne (qui fait quoi)
      var fq = el('label', 'ps-qui-sel'); fq.appendChild(el('span', '', 'Voir pour'));
      var sq = el('select'); var o0 = el('option', '', 'Tout le monde'); o0.value = ''; sq.appendChild(o0);
      (D.elus || []).forEach(function (n) { var o = el('option', '', nomLong(n)); o.value = n; if (n === qui) o.selected = true; sq.appendChild(o); });
      sq.addEventListener('change', function () { qui = sq.value; peindre(); });
      fq.appendChild(sq); bx.appendChild(fq);
      var evs = evsAvecPresences(lundiK, qui), liste = el('div', 'ps-liste'), jc = '';
      if (!evs.length) liste.appendChild(el('p', 'vide', qui ? 'Rien de noté cette semaine pour ' + nomLong(qui) + '.' : 'Aucune présence notée cette semaine.'));
      evs.forEach(function (e) {
        if (e.date !== jc) { jc = e.date; var d = dDe(e.date); liste.appendChild(el('div', 'ps-jour', JOURS[d.getDay()] + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()])); }
        var t = TYPES[typeDe(e)], c = el('div', 'ps-ev'); c.style.setProperty('--c', t.c);
        var l1 = el('div', 'ps-l1'); l1.appendChild(el('span', 'ps-h', e.heure ? hFmt(e.heure) : '—')); l1.appendChild(el('span', 'ps-t', e.titre)); c.appendChild(l1);
        if (e.lieu) c.appendChild(el('div', 'ps-lieu', '→ ' + e.lieu));
        var p = D.presences[e.id] || {}, a = [], b = [];
        Object.keys(p).forEach(function (x) { if (qui && x !== qui) return; if (p[x] === 'present') a.push(COURT(x)); else if (p[x] === 'peut') b.push(COURT(x)); });
        if (a.length) c.appendChild(el('div', 'ps-qui', '✓ ' + a.join(', ')));
        if (b.length) c.appendChild(el('div', 'ps-peut', 'Peut-être : ' + b.join(', ')));
        liste.appendChild(c);
      });
      bx.appendChild(liste);
      // Partage (texte pour les militants : sans la réunion de groupe interne ni le collaborateur)
      var info = el('p', 'ps-info', qui ? 'Le partage portera sur l\'agenda de ' + nomLong(qui) + ' (sans la réunion de groupe interne).' : 'Partage pour les militant·es : liste des élu·es présent·es, sans la réunion de groupe interne.');
      var act = el('div', 'ps-actions'), msg = el('p', 'ps-msg');
      function bouton(txt, f) { var b = el('button', 'bt-ps', txt); b.type = 'button'; b.addEventListener('click', f); act.appendChild(b); }
      function copier(t) {
        (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { msg.textContent = '✓ Copié : collez-le dans Telegram, WhatsApp ou un mail.'; })
          .catch(function () { var ta = el('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); msg.textContent = '✓ Copié.'; } catch (x) { msg.textContent = 'Copie impossible ici.'; } ta.remove(); });
      }
      bouton('📋 Copier', function () { copier(texteSemaine(lundiK, true, qui)); });
      bouton('📤 Partager', function () {
        var t = texteSemaine(lundiK, true, qui);
        if (navigator.share) navigator.share({ title: 'Présences des élu·es Vivre Mieux', text: t }).catch(function () {});
        else { copier(t); msg.textContent = 'Partage direct indisponible sur cet appareil : le texte a été copié.'; }
      });
      var titreSem = function () { var lu2 = dDe(lundiK); return 'Présences Vivre Mieux semaine du ' + lu2.getDate() + ' ' + MOIS[lu2.getMonth()] + (qui ? ' ' + nomLong(qui) : ''); };
      bouton('⬇️ PDF', function () { telechargerDoc('pdf', titreSem(), texteSemaine(lundiK, true, qui), msg); });
      bouton('🖼️ Image', function () { telechargerDoc('png', titreSem(), texteSemaine(lundiK, true, qui), msg); });
      bx.appendChild(info); bx.appendChild(act); bx.appendChild(msg);
      // Mon agenda personnel : la semaine affichée, ou un abonnement qui se met à jour tout seul
      var pers = qui || moi;
      if (pers && D.cles_agenda) {
        var za = el('div', 'ps-monag'); za.appendChild(el('b', '', '📅 Dans l\'agenda personnel de ' + nomLong(pers)));
        var ag = el('div', 'ps-actions');
        var a1 = el('a', 'bt-ps', '⬇️ Télécharger le .ics de la semaine'); a1.href = lienAbonnement(pers, true) + '&du=' + lundiK + '&au=' + cle(di);
        var a2 = el('button', 'bt-ps', '📅 Ajouter à mon agenda'); a2.type = 'button'; a2.addEventListener('click', function () { ouvrirAbonnement(pers); });
        ag.appendChild(a1); ag.appendChild(a2); za.appendChild(ag); bx.appendChild(za);
      }
      var f = el('button', 'gest-fermer', 'Fermer'); f.type = 'button'; f.addEventListener('click', fermer); bx.appendChild(f);
    }
    peindre();
  }

  // ---------- Bouton « Partager » : semaine en cours, présences, ou agenda jusqu'à la fin du mois ----------
  function texteListe(titre, sousTitre, evs) {
    var lignes = [titre, sousTitre, ''], jc = '', n = 0;
    evs.forEach(function (e) {
      if (e.date !== jc) { jc = e.date; var d = dDe(e.date); lignes.push((n ? '\n' : '') + JOURS[d.getDay()].toUpperCase() + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()].toUpperCase()); }
      n++;
      lignes.push('• ' + (e.heure ? e.heure.replace(':', 'h') + ' · ' : '') + e.titre);
      if (e.lieu || e.quartier) lignes.push('  📍 ' + (e.lieu || '') + (e.quartier ? (e.lieu ? ' (' + e.quartier + ')' : e.quartier) : ''));
      if (e.lien) lignes.push('  🔗 ' + e.lien);
    });
    if (!n) lignes.push('Aucun rendez-vous.');
    return lignes.join('\n');
  }
  function evsPeriode(debutK, finK) {
    return D.evenements.filter(function (e) { return e.date >= debutK && e.date <= finK && TYPES[typeDe(e)].g !== 'majo' && e.type !== 'Réunion de groupe'; })
      .sort(function (a, b) { return (a.date + (a.heure || '99')).localeCompare(b.date + (b.heure || '99')); });
  }
  // ---------- Télécharger en image (PNG) ou en PDF, sans passer par l'impression ----------
  function nomFichier(t) { return norm(t).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'vivre-mieux'; }
  function dessinerTexte(titre, t) {
    var W = 1080, P = 70, LH = 46, c = document.createElement('canvas'), x = c.getContext('2d');
    var F = '"Outfit", Arial, sans-serif', lignes = [], coupes = [];
    x.font = '400 30px ' + F;
    function couper(l, font, larg) {
      x.font = font; var mots = l.split(' '), cur = '', out = [];
      mots.forEach(function (m) {
        var e = cur ? cur + ' ' + m : m;
        if (x.measureText(e).width <= larg) { cur = e; return; }
        if (cur) out.push(cur); cur = '';
        while (x.measureText(m).width > larg) { var n = m.length; while (n > 1 && x.measureText(m.slice(0, n)).width > larg) n--; out.push(m.slice(0, n)); m = m.slice(n); } // liens très longs
        cur = m;
      });
      out.push(cur); return out;
    }
    t.split('\n').forEach(function (l, i) {
      var titreJour = /^(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/i.test(l.trim());
      var gras = i === 0 || titreJour, font = (gras ? '600 ' : '400 ') + (i === 0 ? '34px ' : '30px ') + F;
      if (!l.trim()) { lignes.push({ t: '', f: font, vide: true }); return; }
      var retrait = /^\s/.test(l) ? 34 : 0, puce = /^[•✓❔-]/.test(l.trim()) ? 26 : 0;
      couper(l.trim(), font, W - 2 * P - retrait - puce).forEach(function (s2, j) { lignes.push({ t: s2, f: font, x: P + retrait + (j ? puce : 0), c: titreJour ? '#158c57' : i === 1 ? '#5b6a61' : '#123326' }); });
    });
    var H0 = 190, H = H0 + lignes.reduce(function (s, l) { return s + (l.vide ? LH / 2 : LH); }, 0) + 110;
    c.width = W; c.height = H; x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
    // bandeau bicolore
    x.fillStyle = '#f5b5d2'; x.fillRect(0, 0, W, 130);
    x.fillStyle = '#158c57'; x.beginPath(); x.moveTo(W * 0.52, 0); x.lineTo(W, 0); x.lineTo(W, 130); x.lineTo(W * 0.49, 130); x.closePath(); x.fill();
    x.font = '400 64px "Bebas Neue", Impact, sans-serif'; x.textBaseline = 'middle'; x.textAlign = 'center';
    x.lineWidth = 6; x.strokeStyle = '#0e6b41'; x.strokeText('VIVRE MIEUX TOULOUSE', W / 2, 62); x.fillStyle = '#fff'; x.fillText('VIVRE MIEUX TOULOUSE', W / 2, 62);
    x.font = '600 20px ' + F; x.lineWidth = 3; x.strokeText('GROUPE MUNICIPAL D\'OPPOSITION', W / 2, 108); x.fillStyle = '#fff'; x.fillText('GROUPE MUNICIPAL D\'OPPOSITION', W / 2, 108);
    x.textAlign = 'left'; x.textBaseline = 'alphabetic';
    var y = H0;
    lignes.forEach(function (l) { if (l.vide) { y += LH / 2; coupes.push(y); return; } x.font = l.f; x.fillStyle = l.c; x.fillText(l.t, l.x, y); y += LH; coupes.push(y - 30); });
    x.fillStyle = '#f5b5d2'; x.fillRect(P, H - 70, W - 2 * P, 3);
    x.font = '400 22px ' + F; x.fillStyle = '#8a958f'; x.fillText('agenda.vivremieuxtoulouse.fr', P, H - 30);
    return { canvas: c, coupes: coupes };
  }
  function envoyerFichier(blob, nom, msg) {
    var f = null; try { f = new File([blob], nom, { type: blob.type }); } catch (e) {}
    // Téléphone : feuille de partage (Enregistrer, WhatsApp, Telegram…) ; ordinateur : téléchargement direct
    if (f && matchMedia('(pointer:coarse)').matches && navigator.canShare && navigator.canShare({ files: [f] })) {
      navigator.share({ files: [f], title: nom }).catch(function () {}); return;
    }
    var u = URL.createObjectURL(blob), a = el('a'); a.href = u; a.download = nom; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(u); }, 4000);
    if (msg) msg.textContent = '✓ Fichier téléchargé : ' + nom;
  }
  var jspdfP = null;
  function telechargerDoc(fmt, titre, t, msg) {
    if (msg) msg.textContent = 'Préparation…';
    var polices = document.fonts ? Promise.all([document.fonts.load('400 30px Outfit'), document.fonts.load('600 30px Outfit'), document.fonts.load('64px "Bebas Neue"')]).catch(function () {}) : Promise.resolve();
    polices.then(function () {
      var r = dessinerTexte(titre, t), c = r.canvas, nom = nomFichier(titre);
      if (fmt === 'png') { c.toBlob(function (b) { envoyerFichier(b, nom + '.png', msg); }, 'image/png'); return; }
      if (!jspdfP) jspdfP = new Promise(function (ok, ko) { var s = document.createElement('script'); s.src = 'lib/jspdf.umd.min.js'; s.onload = function () { ok(window.jspdf.jsPDF); }; s.onerror = function () { jspdfP = null; ko(); }; document.head.appendChild(s); });
      return jspdfP.then(function (JsPDF) {
        var pdf = new JsPDF({ unit: 'mm', format: 'a4' }), pxMm = c.width / 190, hautPage = Math.floor(277 * pxMm), y0 = 0, page = 0;
        while (y0 < c.height - 5) {
          var fin = Math.min(c.height, y0 + hautPage);
          if (fin < c.height) { var cand = r.coupes.filter(function (k) { return k > y0 + 100 && k <= fin; }); if (cand.length) fin = cand[cand.length - 1]; }
          var p = document.createElement('canvas'); p.width = c.width; p.height = fin - y0;
          p.getContext('2d').drawImage(c, 0, y0, c.width, fin - y0, 0, 0, c.width, fin - y0);
          if (page++) pdf.addPage();
          pdf.addImage(p.toDataURL('image/jpeg', 0.92), 'JPEG', 10, 10, 190, (fin - y0) / pxMm);
          y0 = fin;
        }
        envoyerFichier(pdf.output('blob'), nom + '.pdf', msg);
      });
    }).catch(function () { if (msg) msg.textContent = 'Le fichier n\'a pas pu être créé. Réessayez.'; });
  }

  function boutonsPartage(zone, getTexte, titreDoc) {
    var act = el('div', 'ps-actions'), msg = el('p', 'ps-msg');
    function copier(t) {
      (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { msg.textContent = '✓ Copié : collez-le dans Telegram, WhatsApp ou un mail.'; })
        .catch(function () { var ta = el('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); msg.textContent = '✓ Copié.'; } catch (x) { msg.textContent = 'Copie impossible ici.'; } ta.remove(); });
    }
    function b(txt, f) { var x = el('button', 'bt-ps', txt); x.type = 'button'; x.addEventListener('click', f); act.appendChild(x); }
    b('📋 Copier', function () { copier(getTexte()); });
    b('📤 Partager', function () { var t = getTexte(); if (navigator.share) navigator.share({ title: titreDoc(), text: t }).catch(function () {}); else { copier(t); msg.textContent = 'Partage direct indisponible sur cet appareil : le texte a été copié.'; } });
    b('⬇️ PDF', function () { telechargerDoc('pdf', titreDoc(), getTexte(), msg); });
    b('🖼️ Image', function () { telechargerDoc('png', titreDoc(), getTexte(), msg); });
    zone.appendChild(act); zone.appendChild(msg);
    // envoi direct dans une messagerie
    var apps = grilleApps(getTexte, titreDoc, null, null); apps.classList.add('ps-apps');
    zone.insertBefore(apps, act);
  }
  function ouvrirPartage() {
    var lundiK = new Date().getDay() === 0 ? cle(ajout(lundi(new Date()), 7)) : cle(lundi(new Date()));
    var lu = dDe(lundiK), di = ajout(lu, 6);
    var finMois = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0);
    var libSem = 'Semaine du ' + lu.getDate() + (lu.getMonth() !== di.getMonth() ? ' ' + MOIS[lu.getMonth()] : '') + ' au ' + di.getDate() + ' ' + MOIS[di.getMonth()] + ' ' + di.getFullYear();
    var OPTIONS = [
      ['semaine', 'Tous les événements de la semaine', libSem, function () { return texteListe('📅 Agenda Vivre Mieux', libSem, evsPeriode(lundiK, cle(di))); }],
      ['presences', 'Les événements où les élu·es sont présent·es', libSem, function () { return texteSemaine(lundiK, true, ''); }],
      ['mois', 'L\'agenda du mois', 'du ' + new Date().getDate() + ' au ' + finMois.getDate() + ' ' + MOIS[finMois.getMonth()], function () { var s = 'Du ' + new Date().getDate() + ' au ' + finMois.getDate() + ' ' + MOIS[finMois.getMonth()] + ' ' + finMois.getFullYear(); return texteListe('📅 Agenda Vivre Mieux · ' + MOIS[finMois.getMonth()], s, evsPeriode(AUJ, cle(finMois))); }]
    ];
    if (moi && D.elus && D.elus.indexOf(moi) >= 0) {
      var pn = moi.replace(/ \(collaborateur\)$/, '').split(' ')[0];
      OPTIONS.push(['moi', 'Agenda de ' + pn, 'Mes présences et « peut-être », à partir d\'aujourd\'hui', function () { var d = new Date(); return texteListe('📅 Agenda de ' + nomLong(moi), 'À partir du ' + d.getDate() + ' ' + MOIS[d.getMonth()] + ' ' + d.getFullYear(), mesEvenements(AUJ)); }]);
    }
    var choix = 'semaine';
    var m = el('div', 'modale'), bx = el('div', 'modale-boite gestion pres-sem'); bx.setAttribute('role', 'dialog');
    m.appendChild(bx); document.body.appendChild(m);
    m.addEventListener('click', function (e) { if (e.target === m) m.remove(); });
    bx.appendChild(el('h2', '', 'Partager l\'agenda'));
    bx.appendChild(el('p', '', 'Que voulez-vous partager ?'));
    var liste = el('div', 'part-opts');
    OPTIONS.forEach(function (o, i) {
      var l = el('label', 'part-opt'); var r = el('input'); r.type = 'radio'; r.name = 'part'; r.value = o[0]; r.checked = i === 0;
      r.addEventListener('change', function () { choix = o[0]; apercu(); });
      l.appendChild(r); var t = el('span'); t.appendChild(el('b', '', (i + 1) + '. ' + o[1])); t.appendChild(el('small', '', o[2])); l.appendChild(t); liste.appendChild(l);
    });
    bx.appendChild(liste);
    var ap = el('pre', 'part-apercu'); bx.appendChild(ap);
    function opt() { return OPTIONS.filter(function (o) { return o[0] === choix; })[0]; }
    function apercu() { ap.textContent = opt()[3](); }
    apercu();
    bx.appendChild(el('p', 'ps-info', 'Sans l\'agenda de la majorité ni la réunion de groupe interne.'));
    boutonsPartage(bx, function () { return opt()[3](); }, function () { return choix === 'moi' ? 'Agenda de ' + nomLong(moi) : 'Agenda Vivre Mieux · ' + opt()[1]; });
    var f = el('button', 'gest-fermer', 'Fermer'); f.type = 'button'; f.addEventListener('click', function () { m.remove(); }); bx.appendChild(f);
  }

  // ---------- Code d'accès du groupe ----------
  function afficherCode() {
    var v = document.getElementById('vue'); v.textContent = '';
    var b = el('form', 'code-acces');
    b.appendChild(el('h2', '', 'Accès réservé'));
    b.appendChild(el('p', '', 'Cette plateforme est réservée au groupe Vivre Mieux. Saisissez le code d\'accès transmis par Hugo (une seule fois sur cet appareil).'));
    var i = el('input'); i.type = 'password'; i.autocomplete = 'current-password'; i.placeholder = 'Code d\'accès'; i.required = true;
    var bt = el('button', 'bt-valider', 'Entrer'); bt.type = 'submit';
    var msg = el('p', 'nb');
    b.appendChild(i); b.appendChild(bt); b.appendChild(msg);
    b.addEventListener('submit', function (e) {
      e.preventDefault(); bt.disabled = true; msg.textContent = 'Vérification…';
      fetch('api.php', { method: 'POST', body: new URLSearchParams({ a: 'code', code: i.value.trim() }) }).then(function (r) { return r.json(); }).then(function (d) {
        bt.disabled = false;
        if (!d.ok) { msg.textContent = 'Code incorrect.'; i.select(); return; }
        document.cookie = 'vmcode=' + encodeURIComponent(i.value.trim()) + '; max-age=34560000; path=/; SameSite=Strict' + (location.protocol === 'https:' ? '; Secure' : '');
        msg.textContent = ''; charger(true);
      }).catch(function () { bt.disabled = false; msg.textContent = 'Pas de connexion. Réessayez.'; });
    });
    v.appendChild(b); setTimeout(function () { i.focus(); }, 50);
  }

  // ---------- Ajouter un rendez-vous : lecture automatique d'un texte collé ----------
  var MOISRE = { janv: 1, janvier: 1, fevr: 2, fev: 2, fevrier: 2, mars: 3, avr: 4, avril: 4, mai: 5, juin: 6, juil: 7, juillet: 7, aout: 8, sept: 9, sep: 9, septembre: 9, oct: 10, octobre: 10, nov: 11, novembre: 11, dec: 12, decembre: 12 };
  function annee(m, j) { // sans année : la prochaine occurrence de cette date
    var a = new Date().getFullYear(), d = new Date(a, m - 1, j);
    if (d < ajout(new Date(), -2)) a++;
    return a;
  }
  function k3(a, m, j) { return a + '-' + ('0' + m).slice(-2) + '-' + ('0' + j).slice(-2); }
  function trouverDate(t) {
    var n = norm(t), m;
    m = /\b(\d{1,2})(?:er)?\s+(janvier|janv|fevrier|fevr|fev|mars|avril|avr|mai|juin|juillet|juil|aout|septembre|sept|sep|octobre|oct|novembre|nov|decembre|dec)\.?(?:\s+(20\d\d))?/.exec(n);
    if (m && +m[1] >= 1 && +m[1] <= 31) { var mo = MOISRE[m[2]]; return k3(m[3] || annee(mo, +m[1]), mo, +m[1]); }
    m = /\b(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?\b/.exec(n);
    if (m && +m[1] >= 1 && +m[1] <= 31 && +m[2] >= 1 && +m[2] <= 12) { var y = m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : annee(+m[2], +m[1]); return k3(y, +m[2], +m[1]); }
    m = /\b(20\d\d)-(\d{2})-(\d{2})\b/.exec(n); if (m) return m[0];
    if (/\bapres-demain\b/.test(n)) return cle(ajout(new Date(), 2));
    if (/\bdemain\b/.test(n)) return cle(ajout(new Date(), 1));
    if (/\b(aujourd'hui|ce soir|ce midi|ce matin)\b/.test(n)) return AUJ;
    m = /\b(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/.exec(n);
    if (m) { var w = JOURS.indexOf(m[1]), d = new Date(), ec = (w - d.getDay() + 7) % 7; if (/prochain/.test(n.slice(m.index, m.index + 25)) && ec === 0) ec = 7; return cle(ajout(d, ec)); }
    return '';
  }
  function trouverHeure(t) {
    var n = norm(t).replace(/\b\d{1,2}[\/.]\d{1,2}([\/.]\d{2,4})?\b/g, ' ');
    var m = /\b([01]?\d|2[0-3])\s*(?:h|:)\s*([0-5]\d)?(?![\d])/.exec(n);
    if (m) return ('0' + m[1]).slice(-2) + ':' + (m[2] || '00');
    if (/\bmidi\b/.test(n)) return '12:00';
    return '';
  }
  function trouverLieu(t) {
    var m = /(?:^|\n)\s*(?:lieu|adresse|ou|où|rendez-vous|rdv)\s*[:\-–]\s*([^\n]{3,140})/i.exec(t) || /📍\s*([^\n]{3,140})/.exec(t);
    if (m) return m[1].trim();
    m = /\b((?:salle|maison de (?:quartier|la citoyenneté|l'économie|la culture)|maison|centre (?:culturel|social|d'animation)|espace|place|parc|jardin|mairie de quartier|capitole|gymnase|école|groupe scolaire|collège|lycée|médiathèque|bibliothèque|théâtre|halle|salle des fêtes|marché|cinéma|bar|café)\b[^\n.;]{2,80})/i.exec(t);
    return m ? m[1].replace(/\s*(?:à|a|de)\s*\d{1,2}\s*h.*$/i, '').trim() : '';
  }
  var MOTS_THEME = [
    [/r[ée]union publique|concertation|atelier citoyen|r[ée]union de (?:quartier|concertation)|bilan de mandat/, 'Réunion publique'],
    [/inauguration/, 'Inauguration'], [/c[ée]r[ée]monie|comm[ée]moration|d[ée]p[ôo]t de gerbe/, 'Cérémonie'],
    [/conseil municipal/, 'Conseil municipal'], [/commission/, 'Commission'],
    [/manif|rassemblement|gr[èe]ve|mobilisation|tractage|porte-?[àa]-?porte|marche (?:pour|contre)|piquet/, 'Militant'],
    [/conf[ée]rence|table ronde|d[ée]bat|colloque|rencontre-d[ée]bat/, 'Conférence'],
    [/concert|exposition|expo\b|spectacle|vernissage|festival|th[ée][âa]tre|cin[ée]ma|projection|lecture|danse/, 'Culture'],
    [/assembl[ée]e g[ée]n[ée]rale|\bag\b|comit[ée] de quartier|association|f[êe]te de quartier|vide-grenier|repas de quartier|apéro/, 'Association de quartier']
  ];
  function trouverTheme(t) { var n = t.toLowerCase(); for (var i = 0; i < MOTS_THEME.length; i++) if (MOTS_THEME[i][0].test(n)) return MOTS_THEME[i][1]; return 'Autre'; }
  function trouverTitre(t) {
    var m = /(?:^|\n)\s*(?:objet|sujet|titre)\s*:\s*([^\n]{3,160})/i.exec(t); if (m) return m[1].trim();
    var lignes = t.split(/\n+/).map(function (l) { return l.replace(/^[\s•\-–*#>]+/, '').trim(); }).filter(function (l) {
      return l.length > 3 && !/^(bonjour|bonsoir|madame|monsieur|mesdames|cher|chère|chers|salut|coucou|hello|de\s*:|à\s*:|envoyé|le .* a écrit)/i.test(l) && !/^https?:\/\//.test(l);
    });
    var l = lignes[0] || ''; if (l.length > 110) l = l.slice(0, 107).replace(/\s+\S*$/, '') + '…';
    return l;
  }
  function analyser(t) {
    var lienM = /https?:\/\/[^\s<>"')]+/.exec(t);
    return { titre: trouverTitre(t), date: trouverDate(t), heure: trouverHeure(t), lieu: trouverLieu(t), lien: lienM ? lienM[0].replace(/[.,;]+$/, '') : '', type: trouverTheme(t) };
  }

  // Photo : réduite dans le téléphone (1600 px max) avant l'envoi
  function reduirePhoto(fichier) {
    return new Promise(function (ok, ko) {
      var img = new Image(), u = URL.createObjectURL(fichier);
      img.onload = function () {
        var max = 1600, w = img.naturalWidth, h = img.naturalHeight, r = Math.min(1, max / Math.max(w, h));
        var c = document.createElement('canvas'); c.width = Math.round(w * r); c.height = Math.round(h * r);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
        ok({ data: c.toDataURL('image/jpeg', 0.82), canvas: c });
      };
      img.onerror = function () { URL.revokeObjectURL(u); ko(); };
      img.src = u;
    });
  }
  // Lecture du texte d'une photo : module hébergé sur notre serveur (dossier ocr/), chargé seulement au premier usage
  var tesseractP = null;
  function lireTextePhoto(canvas, etat) {
    if (!tesseractP) tesseractP = new Promise(function (ok, ko) {
      var s = document.createElement('script'); s.src = 'ocr/tesseract.min.js';
      s.onload = function () { ok(window.Tesseract); }; s.onerror = function () { tesseractP = null; ko(); }; document.head.appendChild(s);
    });
    var base = new URL('ocr/', location.href).href, wk;
    return tesseractP.then(function (T) {
      etat('Préparation de la lecture (une seule fois)…');
      return T.createWorker('fra', 1, { workerPath: base + 'worker.min.js', corePath: base, langPath: base, gzip: false, cacheMethod: 'write',
        logger: function (m) { if (m.status === 'recognizing text') etat('Lecture de la photo… ' + Math.round(m.progress * 100) + ' %'); } });
    }).then(function (w) { wk = w; return w.recognize(canvas); })
      .then(function (r) { wk.terminate(); return r.data.text || ''; })
      .catch(function (e) { if (wk) wk.terminate(); throw e; });
  }

  var THEMES_AJOUT = [['Réunion de groupe', 'Réunion de groupe'], ['Réunion publique', 'Réunion publique, concertation'], ['Association de quartier', 'Association, comité de quartier'], ['Militant', 'Militant'], ['Culture', 'Culture'], ['Conférence', 'Conférence, café-débat'], ['Commission', 'Commission'], ['Conseil municipal', 'Conseil municipal'], ['Inauguration', 'Inauguration'], ['Cérémonie', 'Cérémonie, commémoration'], ['Mairie', 'Événement mairie'], ['Autre', 'Autre']];

  // Couleurs proposées à la création (celles des thèmes, reprises dans l'agenda Gmail)
  var COULEURS_AJOUT = [['#b39ddb', 'Glycine (réunion de groupe)'], ['#3f51b5', 'Myrtille (protocole)'], ['#039be5', 'Paon (commission)'], ['#e67c73', 'Flamant (quartier)'], ['#e08a1e', 'Mandarine (association)'], ['#e00000', 'Rouge (militant)'], ['#a9874f', 'Doré (culture)'], ['#0b8043', 'Basilic (conférence)'], ['#616161', 'Graphite']];

  // correction = true : Hugo modifie un événement venu de la feuille, de l'agenda Gmail ou une réunion de groupe
  function ouvrirAjout(existant, correction) {
    if (!D.ajout_actif) { alert('L\'ajout de rendez-vous sera disponible dès que Hugo aura mis en place le code d\'accès du groupe.'); return; }
    if (!moi) { ouvrirChoix(); return; }
    var e0 = existant || {};
    correction = !!(correction && existant && e0.ajoute !== 'oui');
    var dm = document.querySelector('.modale.ev-detail-m'); if (dm) dm.remove();
    var m = el('div', 'modale'), bx = el('form', 'modale-boite ajout'); bx.setAttribute('role', 'dialog');
    bx.appendChild(el('h2', '', existant ? 'Modifier l\'événement' : 'Ajouter un rendez-vous'));
    if (correction) bx.appendChild(el('p', 'nb', 'La modification s\'affiche pour tous les élus et est recopiée dans l\'agenda Gmail du groupe. La feuille Google n\'est pas modifiée.'));
    var photoData = e0.photo === 'oui' ? 'garder' : '';
    if (!existant) {
      bx.appendChild(el('p', '', 'Collez le message reçu, collez une image ou ajoutez une photo : les champs se remplissent tout seuls. Vérifiez puis ajoutez.'));
      var ta = el('textarea', 'aj-colle'); ta.rows = 4; ta.placeholder = 'Collez ici le mail, le SMS, le message WhatsApp… ou une image copiée';
      bx.appendChild(ta);
    }
    var lignePh = el('div', 'aj-photo');
    var inp = el('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.hidden = true;
    var bph = el('button', 'bt-photo', '📷 ' + (e0.photo === 'oui' ? 'Changer la photo' : 'Ajouter une photo')); bph.type = 'button';
    bph.addEventListener('click', function () { inp.click(); });
    var apercu = el('div', 'aj-apercu'), etat = el('span', 'nb');
    if (e0.photo === 'oui') { var im0 = el('img'); im0.src = 'api.php?a=photo&id=' + e0.id; im0.alt = ''; apercu.appendChild(im0); }
    lignePh.appendChild(bph); lignePh.appendChild(inp); lignePh.appendChild(etat); lignePh.appendChild(apercu); if (!correction) bx.appendChild(lignePh);

    function champ(lab, type, val, attrs) {
      var l = el('label', 'aj-champ'); l.appendChild(el('span', '', lab));
      var i = type === 'textarea' ? el('textarea') : el('input'); if (type !== 'textarea') i.type = type; i.value = val || '';
      Object.keys(attrs || {}).forEach(function (k) { i.setAttribute(k, attrs[k]); });
      l.appendChild(i); bx.appendChild(l); return i;
    }
    var fT = champ('Titre', 'text', e0.titre, { required: '', maxlength: '160' });
    var dh = el('div', 'aj-dh'); bx.appendChild(dh);
    var fD = champ('Date', 'date', e0.date, { required: '' }), fH = champ('Heure', 'time', e0.heure);
    dh.appendChild(fD.parentNode); dh.appendChild(fH.parentNode);
    var fL = champ('Lieu', 'text', e0.lieu, { maxlength: '200' });
    var fQ = champ('Quartier (facultatif)', 'text', e0.quartier, { maxlength: '80' });
    var ls = el('label', 'aj-champ'); ls.appendChild(el('span', '', 'Thème')); var fY = el('select');
    var themes = THEMES_AJOUT.slice();
    if (e0.type && !themes.some(function (x) { return x[0] === e0.type; })) themes.unshift([e0.type, e0.type]); // thème d'origine (ex. Réunion officielle) gardé tel quel
    themes.forEach(function (x) { var o = el('option', '', x[1]); o.value = x[0]; fY.appendChild(o); });
    fY.value = themes.some(function (x) { return x[0] === e0.type; }) ? e0.type : 'Autre'; ls.appendChild(fY); bx.appendChild(ls);
    var fK = champ('Lien (facultatif)', 'url', e0.lien, { placeholder: 'https://…' });
    var fX = champ('Détails (facultatif)', 'textarea', e0.details, { rows: '3', maxlength: '1500' });
    // Important + couleur + envoi aux membres
    var li = el('label', 'aj-pres aj-imp'); var fI = el('input'); fI.type = 'checkbox'; fI.checked = e0.important === 'oui';
    li.appendChild(fI); li.appendChild(document.createTextNode(' ')); li.appendChild(el('span', 'imp-mini', 'IMPORTANT')); li.appendChild(document.createTextNode(' Marquer comme important')); bx.appendChild(li);
    var couleur = e0.couleur || '';
    var lc = el('div', 'aj-champ'); lc.appendChild(el('span', '', 'Couleur'));
    var rg = el('div', 'aj-couleurs');
    function pastille(v, nom) {
      var b = el('button', 'pastille' + (v === couleur ? ' choisie' : '')); b.type = 'button'; b.title = nom; b.setAttribute('aria-label', nom);
      if (v) b.style.background = v; else { b.classList.add('auto'); b.textContent = 'Thème'; }
      b.addEventListener('click', function () { couleur = v; rg.querySelectorAll('.pastille').forEach(function (x) { x.classList.remove('choisie'); }); b.classList.add('choisie'); });
      rg.appendChild(b);
    }
    pastille('', 'Couleur du thème'); COULEURS_AJOUT.forEach(function (x) { pastille(x[0], x[1]); });
    lc.appendChild(rg); bx.appendChild(lc);
    var le = el('label', 'aj-pres'); var fE = el('input'); fE.type = 'checkbox';
    le.appendChild(fE); le.appendChild(document.createTextNode(existant ? ' 📧 Renvoyer l\'invitation à tous les membres (mail pro)' : ' 📧 Envoyer à tous les membres (mail pro)')); if (!correction) bx.appendChild(le);
    var pres = null;
    if (!existant) {
      var lp = el('label', 'aj-pres'); pres = el('input'); pres.type = 'checkbox';
      lp.appendChild(pres); lp.appendChild(document.createTextNode(' Je serai présent·e (' + COURT(moi) + ')')); bx.appendChild(lp);
    }
    function remplir(t) {
      var r = analyser(t);
      if (r.titre) fT.value = r.titre; if (r.date) fD.value = r.date; if (r.heure) fH.value = r.heure;
      if (r.lieu) fL.value = r.lieu; if (r.lien) fK.value = r.lien; fY.value = r.type;
      if (!fX.value) fX.value = t.trim().slice(0, 600);
      [fT, fD, fH, fL].forEach(function (x) { x.classList.toggle('vide-aj', !x.value); });
    }
    if (ta) ta.addEventListener('input', function () { if (ta.value.trim().length > 8) remplir(ta.value); });
    inp.addEventListener('change', function () { traiterPhoto(inp.files[0]); });
    // Coller une image (Ctrl+V ou appui long → Coller) n'importe où dans la fenêtre, ou la glisser-déposer
    function imageDe(dt) { var fs = (dt && dt.files) || []; for (var i = 0; i < fs.length; i++) if (/^image\//.test(fs[i].type)) return fs[i]; return null; }
    bx.addEventListener('paste', function (ev) { var f = imageDe(ev.clipboardData); if (f) { ev.preventDefault(); traiterPhoto(f); } });
    bx.addEventListener('dragover', function (ev) { ev.preventDefault(); });
    bx.addEventListener('drop', function (ev) { var f = imageDe(ev.dataTransfer); if (f) { ev.preventDefault(); traiterPhoto(f); } });
    function traiterPhoto(f) {
      if (!f) return;
      etat.textContent = 'Préparation de la photo…';
      reduirePhoto(f).then(function (r) {
        photoData = r.data; apercu.textContent = ''; var im = el('img'); im.src = r.data; im.alt = ''; apercu.appendChild(im);
        bph.textContent = '📷 Changer la photo';
        if (existant) { etat.textContent = ''; return; }
        return lireTextePhoto(r.canvas, function (s) { etat.textContent = s; }).then(function (txt) {
          etat.textContent = txt.trim() ? 'Photo lue : vérifiez les champs.' : 'Pas de texte lisible : complétez à la main.';
          if (txt.trim()) { ta.value = (ta.value ? ta.value + '\n' : '') + txt.trim(); remplir(ta.value); }
        });
      }).catch(function () { etat.textContent = 'Lecture impossible : complétez à la main (la photo reste jointe).'; });
    }

    var err = el('p', 'aj-err');
    var act = el('div', 'aj-actions');
    var ann = el('button', 'gest-fermer', 'Annuler'); ann.type = 'button'; ann.addEventListener('click', function () { m.remove(); });
    var ok = el('button', 'bt-valider', existant ? 'Enregistrer' : '➕ Ajouter à l\'agenda'); ok.type = 'submit';
    act.appendChild(ann); act.appendChild(ok); bx.appendChild(err); bx.appendChild(act);
    if (correction) { // supprimer ou revenir à l'original, depuis la même fenêtre
      var sec = el('div', 'aj-secondaire');
      if (e0.corrige === 'oui') {
        var bo = el('button', 'lien-discret', '↩ Revenir à l\'original'); bo.type = 'button';
        bo.addEventListener('click', function () { m.remove(); revenirOriginal(e0); }); sec.appendChild(bo);
      }
      var bsu = el('button', 'lien-discret aj-suppr', '🗑 Supprimer cet événement'); bsu.type = 'button';
      bsu.addEventListener('click', function () { m.remove(); btSuppr(e0).click(); }); sec.appendChild(bsu);
      bx.appendChild(sec);
    }
    bx.addEventListener('submit', function (ev) {
      ev.preventDefault(); err.textContent = '';
      if (!fT.value.trim() || !fD.value) { err.textContent = 'Il faut au moins un titre et une date.'; return; }
      if (correction) {
        var code = codeHugo(); if (!code) return;
        // un événement sur plusieurs jours garde sa durée si on change la date de début
        var fin = '';
        if (e0.date_fin && e0.date_fin > e0.date) fin = cle(ajout(dDe(e0.date_fin), Math.round((dDe(fD.value) - dDe(e0.date)) / 86400000)));
        ok.disabled = true; ok.textContent = 'Envoi…';
        var cc = { code: code, id: e0.id, titre: fT.value, date: fD.value, date_fin: fin, heure: fH.value, lieu: fL.value, quartier: fQ.value, type: fY.value, lien: fK.value, details: fX.value, important: fI.checked ? 'oui' : '', couleur: couleur };
        fetch('api.php?a=corriger', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cc) }).then(function (r) { return r.json(); }).then(function (d) {
          if (d.erreur === 'code') { try { localStorage.removeItem('vm-code-envoi'); } catch (x) {} throw new Error('code'); }
          if (!d.ok) throw d;
          store('vm-code-envoi', code); m.remove(); jourChoisi = fD.value; return charger(true);
        }).catch(function (x) { ok.disabled = false; ok.textContent = 'Réessayer'; err.textContent = x && x.message === 'code' ? 'Code d\'envoi incorrect.' : 'La modification n\'a pas pu être enregistrée. Vérifiez la connexion et réessayez.'; });
        return;
      }
      ok.disabled = true; ok.textContent = 'Envoi…';
      var corps = { nom: moi, id: e0.id || '', titre: fT.value, date: fD.value, heure: fH.value, lieu: fL.value, quartier: fQ.value, type: fY.value, lien: fK.value, details: fX.value, photo: photoData, important: fI.checked ? 'oui' : '', couleur: couleur, envoyer: fE.checked ? 'oui' : '' };
      fetch('api.php?a=ajout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) }).then(function (r) { return r.json(); }).then(function (d) {
        if (!d.ok) throw d;
        m.remove();
        if (pres && pres.checked) cocherPour(d.id, moi, 'present');
        jourChoisi = fD.value; return charger(true);
      }).catch(function () { ok.disabled = false; ok.textContent = 'Réessayer'; err.textContent = 'Le rendez-vous n\'a pas pu être enregistré. Vérifiez la connexion et réessayez.'; });
    });
    m.addEventListener('click', function (e) { if (e.target === m) m.remove(); });
    m.appendChild(bx); document.body.appendChild(m);
    if (ta) setTimeout(function () { ta.focus(); }, 50);
  }
  function revenirOriginal(e) {
    if (!confirm('Annuler les modifications de « ' + e.titre + ' » et revenir à la version d\'origine ?')) return;
    var code = codeHugo(); if (!code) return;
    fetch('api.php?a=corriger', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: code, id: e.id, annuler: '1' }) }).then(function (r) { return r.json(); }).then(function (d) {
      if (d.erreur === 'code') { try { localStorage.removeItem('vm-code-envoi'); } catch (x) {} alert('Code incorrect.'); return; }
      if (!d.ok) throw d; store('vm-code-envoi', code);
      var dm = document.querySelector('.modale.ev-detail-m'); if (dm) dm.remove();
      charger(true);
    }).catch(function () { alert('Le retour à l\'original n\'a pas marché. Réessayez.'); });
  }
  function supprimerAjout(e) {
    if (!confirm('Supprimer « ' + e.titre + ' » de l\'agenda ?')) return;
    fetch('api.php', { method: 'POST', body: new URLSearchParams({ a: 'suppr', id: e.id, nom: moi }) }).then(function (r) { return r.json(); }).then(function (d) {
      if (!d.ok) throw d; charger(true);
    }).catch(function () { alert('La suppression n\'a pas pu être faite. Réessayez.'); });
  }
  function voirPhoto(e) {
    var m = el('div', 'modale photo-grande'), im = el('img'); im.src = 'api.php?a=photo&id=' + e.id; im.alt = e.titre;
    m.appendChild(im); m.addEventListener('click', function () { m.remove(); }); document.body.appendChild(m);
  }

  // ---------- Mon agenda : mes présences, à copier, télécharger ou ajouter à mon agenda ----------
  function mesEvenements(debutK) {
    return D.evenements.filter(function (e) { return e.date >= debutK && (D.presences[e.id] || {})[moi]; })
      .sort(function (a, b) { return (a.date + (a.heure || '99')).localeCompare(b.date + (b.heure || '99')); })
      .map(function (e) { return D.presences[e.id][moi] === 'peut' ? Object.assign({}, e, { titre: '❔ ' + e.titre + ' (à confirmer)' }) : e; });
  }
  function barreMonAgenda(debut) {
    var z = el('div', 'monag-barre'), nom = nomLong(moi);
    z.appendChild(el('h2', 'monag-titre', 'Agenda de ' + nom));
    var titre = function () { return 'Agenda de ' + nom; };
    var texte = function () { var d = new Date(); return texteListe('📅 Agenda de ' + nom, 'À partir du ' + d.getDate() + ' ' + MOIS[d.getMonth()] + ' ' + d.getFullYear(), mesEvenements(AUJ)); };
    // les options (copier, partager, PDF, image, agenda) : visibles sur ordinateur, repliées dans « Options » sur téléphone
    var opt = el('details', 'monag-opt'); var sm = el('summary', 'monag-opt-bt', 'Options'); opt.appendChild(sm);
    var corps = el('div', 'monag-opt-corps'); opt.appendChild(corps);
    boutonsPartage(corps, texte, titre);
    if (D.cles_agenda) {
      var ag = el('div', 'ps-actions monag-ag');
      var a2 = el('button', 'bt-ps', '📅 Ajouter à mon agenda'); a2.type = 'button'; a2.addEventListener('click', function () { ouvrirAbonnement(moi); });
      var a1 = el('a', 'bt-ps', '⬇️ Télécharger le .ics'); a1.href = lienAbonnement(moi, true) + '&du=' + AUJ;
      ag.appendChild(a2); ag.appendChild(a1); corps.appendChild(ag);
    }
    if (window.innerWidth >= 760) opt.open = true;
    z.appendChild(opt);
    return z;
  }

  // Bouton : icône + libellé (sur téléphone, il devient un petit rond façon « stories », libellé court dessous)
  // Toutes les fenêtres : une croix bien visible en haut à droite (remplace le bouton « Fermer » du bas)
  new MutationObserver(function (muts) {
    muts.forEach(function (mu) { mu.addedNodes.forEach(function (n) {
      if (!n.classList || !n.classList.contains('modale') || n.id === 'choix-nom' || n.classList.contains('chat-m')) return;
      var bx = n.querySelector('.modale-boite'); if (!bx || bx.querySelector('.croix')) return;
      var bas = [].filter.call(bx.children, function (c) { return c.classList.contains('gest-fermer'); })[0];
      var x = el('button', 'croix', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Fermer'); x.title = 'Fermer';
      x.addEventListener('click', function () { if (bas) bas.click(); else n.remove(); });
      if (bas) bas.hidden = true;
      bx.insertBefore(x, bx.firstChild);
    }); });
  }).observe(document.body, { childList: true });
  function habiller(b, ic, txt, court) { b.textContent = ''; b.appendChild(el('span', 'ic', ic)); b.appendChild(el('span', 'lb', txt)); b.setAttribute('data-court', court); b.title = txt; }

  // ---------- Ordinateur : grille 3 jours avec les heures ----------
  var debut3 = '';
  var formatAg = 'liste'; // la liste s'ouvre toujours en premier ; la grille seulement à la demande
  try { localStorage.removeItem('vm-format'); } catch (x) {}
  var NB_JOURS = 3, H_DEB = 8, H_FIN = 23, PX_H = 54;
  function grandEcran() { return window.innerWidth >= 1000; }
  var etaitGrand = grandEcran();
  window.addEventListener('resize', function () { var g = grandEcran(); if (g !== etaitGrand) { etaitGrand = g; if (vue === 'agenda') rendre(); } });
  function minutes(h) { var p = (h || '').split(':'); return (+p[0] || 0) * 60 + (+p[1] || 0); }
  // sans doublon : même jour, même heure, même titre (ex. ligne de la feuille + agenda Gmail)
  function sansDoublons(evs) {
    var vus = {};
    return evs.filter(function (e) { var k = (e.date || '') + '|' + (e.heure || '') + '|' + norm(e.titre).replace(/[^a-z0-9]/g, ''); if (vus[k]) return false; vus[k] = 1; return true; });
  }
  function filtreTheme(e) {
    if (monAgenda && !(D.presences[e.id] || {})[moi]) return false; // « Agenda de … » : seulement mes présences et « peut-être »
    if (presElus && !aDesPresences(e)) return false;
    return filtre === 'tout' || TYPES[typeDe(e)].g === filtre || TYPES[typeDe(e)].g === 'majo';
  }
  function surPlusieursJours(e) { return !!(e.date_fin && e.date_fin > e.date); }
  // rendez-vous à placer dans la grille horaire du jour k (avec une heure, sur un seul jour)
  function evsDuJour(k) {
    return sansDoublons(D.evenements.filter(function (e) { return e.date === k && e.heure && !surPlusieursJours(e) && filtreTheme(e); }));
  }
  function colonnes(evs) {
    var l = evs.map(function (e) { var d = minutes(e.heure); return { e: e, d: d, f: d + 90 }; }).sort(function (x, y) { return x.d - y.d; });
    var grp = [], cur = [], fin = -1;
    l.forEach(function (x) { if (cur.length && x.d >= fin) { grp.push(cur); cur = []; fin = -1; } cur.push(x); fin = Math.max(fin, x.f); });
    if (cur.length) grp.push(cur);
    grp.forEach(function (g) {
      var cols = [];
      g.forEach(function (x) { var c = 0; while (cols[c] !== undefined && cols[c] > x.d) c++; cols[c] = x.f; x.col = c; });
      g.forEach(function (x) { x.nb = cols.length; });
    });
    return l;
  }
  function ouvrirEvenement(e) {
    var m = el('div', 'modale ev-detail-m'), bx = el('div', 'modale-boite gestion ev-detail'); bx.setAttribute('role', 'dialog');
    var d = dDe(e.date); bx.appendChild(el('p', 'ev-detail-jour', JOURS[d.getDay()] + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()]));
    bx.appendChild(carteEv(e)); m.appendChild(bx);
    var f = el('button', 'gest-fermer', 'Fermer'); f.type = 'button'; f.addEventListener('click', function () { m.remove(); rendre(); }); bx.appendChild(f);
    m.addEventListener('click', function (x) { if (x.target === m) { m.remove(); rendre(); } });
    document.body.appendChild(m); majPresences();
  }
  function boutonsIcones(e, t) {
    var ic = el('div', 'g-ic');
    if (estHugo()) ic.appendChild(btNotif(function () { return notifDeEv(e); }));
    if (t.g !== 'majo') ic.appendChild(btPartageEv(e));
    if (t.g !== 'majo') {
      var ba = el('button', 'bt-copie bt-cal-ev'); ba.type = 'button'; ba.title = 'Ajouter à mon agenda'; ba.setAttribute('aria-label', 'Ajouter à mon agenda');
      ba.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="1.8" y="2.8" width="12.4" height="11.4" rx="1.8" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M1.8 6.3h12.4M5 1.3v3M11 1.3v3M8 8.3v4M6 10.3h4" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';
      ba.addEventListener('click', function (ev) { ev.stopPropagation(); ouvrirAjoutAgenda(e); }); ic.appendChild(ba);
    }
    ic.appendChild(btCopie(function () { return texteEv(e, true); }, 'Copier cet événement'));
    if (estHugo()) {
      var bm = el('button', 'bt-suppr bt-modif', '✎'); bm.type = 'button'; bm.title = 'Modifier cet événement'; bm.setAttribute('aria-label', 'Modifier « ' + e.titre + ' »');
      bm.addEventListener('click', function (ev) { ev.stopPropagation(); ouvrirAjout(e, e.ajoute !== 'oui'); }); ic.appendChild(bm);
      ic.appendChild(btSuppr(e));
    }
    return ic;
  }
  function dateCourteFr(k) { var d = dDe(k); return d.getDate() + ' ' + MC[d.getMonth()].toLowerCase(); }
  // mode : 'plein' (seul à cette heure), 'serre' (plusieurs côte à côte), 'bande' (journée entière ou plusieurs jours)
  function blocGrille(e, x, mode) {
    var t = TYPES[typeDe(e)], b = el('div', 'g-ev g-' + mode + (e.important === 'oui' ? ' cle' : ''));
    var c = /^#[0-9a-f]{6}$/i.test(e.couleur || '') ? e.couleur : t.c;
    b.style.setProperty('--c', c); b.style.setProperty('--f', /^#[0-9a-f]{6}$/i.test(e.couleur || '') ? e.couleur + '1a' : t.f);
    if (x) {
      b.style.top = ((x.d - H_DEB * 60) / 60 * PX_H) + 'px';
      if (mode === 'plein') b.style.minHeight = (90 / 60 * PX_H - 4) + 'px'; else b.style.height = (90 / 60 * PX_H - 4) + 'px';
      b.style.left = 'calc(' + (x.col / x.nb * 100) + '% + 2px)'; b.style.width = 'calc(' + (100 / x.nb) + '% - 4px)';
    }
    var quand = (e.heure ? hFmt(e.heure) : '') + (surPlusieursJours(e) ? (e.heure ? ' · ' : '') + 'du ' + dateCourteFr(e.date) + ' au ' + dateCourteFr(e.date_fin) : '');
    var lieu = [e.quartier, e.lieu].filter(Boolean).join(' · ');
    var ti = el('button', 'g-t', e.titre); ti.type = 'button'; ti.title = e.titre + ' (voir le détail)';
    ti.addEventListener('click', function (ev) { ev.stopPropagation(); ouvrirEvenement(e); });
    b.title = (quand ? quand + ' · ' : '') + e.titre + (lieu ? ' · ' + lieu : '') + (e.type ? ' · ' + e.type : '');
    if (mode === 'bande') {
      var l = el('div', 'g-bl');
      if (quand) l.appendChild(el('span', 'g-h', quand)); l.appendChild(ti);
      if (lieu) l.appendChild(el('span', 'g-l', lieu));
      b.appendChild(l);
      var r = el('div', 'g-br'); if (t.g !== 'majo') r.appendChild(blocPresence(e.id)); r.appendChild(boutonsIcones(e, t)); b.appendChild(r);
      return b;
    }
    if (mode === 'plein') b.appendChild(boutonsIcones(e, t));
    b.appendChild(el('span', 'g-h', quand + (mode === 'plein' && e.type ? ' · ' + e.type : '')));
    b.appendChild(ti);
    if (lieu && mode === 'plein') b.appendChild(el('span', 'g-l', '📍 ' + lieu));
    if (mode === 'serre') { var rg = el('div', 'g-rang'); if (t.g !== 'majo') rg.appendChild(blocPresence(e.id)); rg.appendChild(boutonsIcones(e, t)); b.appendChild(rg); }
    else if (t.g !== 'majo') b.appendChild(blocPresence(e.id));
    return b;
  }
  function grilleTroisJours() {
    if (!debut3) debut3 = AUJ;
    var z = el('div', 'g3');
    var nav = el('div', 'g3-nav');
    var prec = el('button', 'g3-fl', '‹'); prec.type = 'button'; prec.setAttribute('aria-label', 'Jours précédents'); prec.title = 'Jours précédents';
    var suiv = el('button', 'g3-fl', '›'); suiv.type = 'button'; suiv.setAttribute('aria-label', 'Jours suivants'); suiv.title = 'Jours suivants';
    var auj = el('button', 'g3-auj', 'Aujourd\'hui'); auj.type = 'button'; auj.disabled = debut3 === AUJ;
    var d0 = dDe(debut3), d2 = ajout(d0, NB_JOURS - 1);
    var titre = el('span', 'g3-titre', d0.getDate() + (d0.getMonth() !== d2.getMonth() ? ' ' + MOIS[d0.getMonth()] : '') + ' – ' + d2.getDate() + ' ' + MOIS[d2.getMonth()] + ' ' + d2.getFullYear());
    prec.addEventListener('click', function () { debut3 = cle(ajout(dDe(debut3), -NB_JOURS)); rendre(); });
    suiv.addEventListener('click', function () { debut3 = cle(ajout(dDe(debut3), NB_JOURS)); rendre(); });
    auj.addEventListener('click', function () { debut3 = AUJ; rendre(); });
    nav.appendChild(auj); // (titre « 24 – 26 novembre » retiré : les jours sont déjà en tête de colonne)
    z.appendChild(nav);
    var corps = el('div', 'g3-corps');
    // en-têtes des jours + rendez-vous sans heure ; flèches de part et d'autre
    var tete = el('div', 'g3-tete'); var coin = el('div', 'g3-coin'); coin.appendChild(prec); tete.appendChild(coin);
    var jours = []; for (var i = 0; i < NB_JOURS; i++) jours.push(cle(ajout(d0, i)));
    jours.forEach(function (k) {
      var d = dDe(k), c = el('div', 'g3-jt' + (k === AUJ ? ' auj' : ''));
      c.appendChild(el('span', 'g3-js', JC[d.getDay()])); c.appendChild(el('span', 'g3-jn', String(d.getDate()))); c.appendChild(el('span', 'g3-jm', MOIS[d.getMonth()]));
      tete.appendChild(c);
    });
    var bord = el('div', 'g3-bord'); bord.appendChild(suiv); tete.appendChild(bord);
    // bande du haut : rendez-vous sans heure ou sur plusieurs jours, une seule fois, étalés sur leurs jours
    var kDeb = jours[0], kFin = jours[jours.length - 1];
    var bandeEvs = sansDoublons(D.evenements.filter(function (e) {
      if (!filtreTheme(e)) return false;
      var fin = e.date_fin && e.date_fin > e.date ? e.date_fin : e.date;
      return (!e.heure || surPlusieursJours(e)) && e.date <= kFin && fin >= kDeb;
    })).sort(function (p, q) { return (p.date_fin || p.date).localeCompare(q.date_fin || q.date) || p.titre.localeCompare(q.titre); });
    var bande = null;
    if (bandeEvs.length) {
      bande = el('div', 'g3-bande');
      bande.appendChild(el('div', 'g3-bande-lib', 'Toute la journée'));
      var longs = bandeEvs.filter(function (e) { return e.date_fin && (dDe(e.date_fin) - dDe(e.date)) / 864e5 >= 7; });
      bandeEvs = bandeEvs.filter(function (e) { return longs.indexOf(e) < 0; });
      if (longs.length) {
        var dl = el('details', 'g3-longs'); var sm = el('summary', '', '📌 ' + longs.length + ' événement' + (longs.length > 1 ? 's' : '') + ' sur plusieurs semaines (expositions, concertations…)');
        dl.appendChild(sm); longs.forEach(function (e) { dl.appendChild(blocGrille(e, null, 'bande')); });
        dl.style.gridColumn = '2 / ' + (jours.length + 2); bande.appendChild(dl);
      }
      bandeEvs.forEach(function (e) {
        var fin = e.date_fin && e.date_fin > e.date ? e.date_fin : e.date;
        var i0 = Math.max(0, jours.indexOf(e.date < kDeb ? kDeb : e.date)), i1 = jours.indexOf(fin > kFin ? kFin : fin);
        var bl = blocGrille(e, null, 'bande'); bl.style.gridColumn = (i0 + 2) + ' / ' + (i1 + 3);
        bande.appendChild(bl);
      });
    }
    corps.appendChild(tete);
    if (bande) corps.appendChild(bande); // hors de l'en-tête collant : ne reste pas affichée en défilant
    // grille horaire
    // plage horaire : 8h-23h, élargie si un rendez-vous tombe en dehors
    H_DEB = 8; H_FIN = 23;
    jours.forEach(function (k) { evsDuJour(k).forEach(function (e) { var h = Math.floor(minutes(e.heure) / 60); if (h < H_DEB) H_DEB = h; if (h + 2 > H_FIN) H_FIN = Math.min(24, h + 2); }); });
    var g = el('div', 'g3-grille'); g.style.height = ((H_FIN - H_DEB) * PX_H) + 'px';
    var axe = el('div', 'g3-axe');
    for (var h = H_DEB; h < H_FIN; h++) { var lh = el('span', 'g3-hr', ('0' + h).slice(-2) + 'h'); lh.style.top = ((h - H_DEB) * PX_H) + 'px'; axe.appendChild(lh); }
    g.appendChild(axe);
    jours.forEach(function (k) {
      var col = el('div', 'g3-col' + (k === AUJ ? ' auj' : ''));
      colonnes(evsDuJour(k)).forEach(function (x) { var bg = blocGrille(x.e, x, x.nb > 1 ? 'serre' : 'plein'); if (x.nb >= 4) bg.classList.add('tres-serre'); col.appendChild(bg); });
      if (k === AUJ) { var n = new Date(), mn = n.getHours() * 60 + n.getMinutes(); if (mn >= H_DEB * 60) { var ln = el('div', 'g3-now'); ln.style.top = ((mn - H_DEB * 60) / 60 * PX_H) + 'px'; col.appendChild(ln); } }
      g.appendChild(col);
    });
    g.appendChild(el('div', 'g3-bord'));
    corps.appendChild(g); z.appendChild(corps);
    setTimeout(majPresences, 0);
    return z;
  }
  function vueAgenda(v) {
    // Barre d'outils : calendrier + légende repliée
    var bAj = el('button', 'bt-ajout'); habiller(bAj, '➕', 'Ajouter un RDV', 'Ajouter'); bAj.type = 'button'; bAj.title = 'Ajouter un rendez-vous';
    bAj.addEventListener('click', function () { ouvrirAjout(); });
    var outils = el('div', 'outils-ag');
    var bcal = el('button', 'bt-cal'); habiller(bcal, '📅', 'Choisir un jour', 'Jour'); bcal.type = 'button';
    var pop = el('div', 'cal-pop'); pop.hidden = true;
    bcal.addEventListener('click', function (e) { e.stopPropagation(); pop.hidden = !pop.hidden; if (!pop.hidden) dessinerCal(pop, moisCal); });
    var wrap = el('div', 'cal-wrap'); wrap.appendChild(bcal); wrap.appendChild(bAj); wrap.appendChild(pop); outils.appendChild(wrap);
    // Trier par thème (menu déroulant à droite)
    var tl = el('label', 'tri-theme'); var ts = el('select'); ts.setAttribute('aria-label', 'Trier par thème');
    FILTRES.forEach(function (x) { var o = el('option', '', x[0] === 'tout' ? 'Trier par thème' : x[1]); o.value = x[0]; if (x[0] === filtre) o.selected = true; ts.appendChild(o); });
    ts.addEventListener('change', function () { filtre = ts.value; rendre(); });
    var bps = el('button', 'bt-presences bt-nospres' + (presElus ? ' on' : '')); bps.type = 'button';
    if (presElus) habiller(bps, '✕', 'Fermer présences élus', 'Fermer'); else habiller(bps, '👥', 'Présences élus', 'Présences');
    bps.title = presElus ? 'Revenir à tout l\'agenda' : 'Voir seulement les rendez-vous où des élu·es sont présent·es ou peut-être';
    bps.setAttribute('aria-pressed', presElus ? 'true' : 'false');
    bps.addEventListener('click', function () { presElus = !presElus; if (presElus) monAgenda = false; jourChoisi = ''; rendre(); window.scrollTo(0, 0); });
    tl.appendChild(el('span', 'ic', '🏷️')); tl.appendChild(ts); tl.setAttribute('data-court', 'Thèmes'); outils.appendChild(tl);
    var pw = el('div', 'pres-wrap'); pw.appendChild(bps); outils.appendChild(pw);
    var bpa = el('button', 'bt-presences bt-partager'); habiller(bpa, '📤', 'Partager', 'Partager'); bpa.type = 'button';
    bpa.addEventListener('click', ouvrirPartage);
    var paw = el('div', 'part-wrap'); paw.appendChild(bpa); outils.appendChild(paw);
    // Agenda personnel (bouton rose) : seulement si un nom est choisi dans « Je coche pour »
    if (moi && D.elus && D.elus.indexOf(moi) >= 0) {
      var prenom = moi.replace(/ \(collaborateur\)$/, '').split(' ')[0];
      var bma = el('button', 'bt-monag' + (monAgenda ? ' on' : '')); if (monAgenda) habiller(bma, '✕', 'Fermer mon agenda', 'Fermer'); else habiller(bma, '🙋', 'Agenda de ' + prenom, prenom); bma.type = 'button';
      bma.setAttribute('aria-pressed', monAgenda ? 'true' : 'false');
      bma.addEventListener('click', function () { monAgenda = !monAgenda; if (monAgenda) presElus = false; jourChoisi = ''; rendre(); window.scrollTo(0, 0); });
      var mw = el('div', 'monag-wrap'); mw.appendChild(bma); outils.appendChild(mw);
    } else monAgenda = false;
    var bmode = el('button', 'car-mode', modeJour ? '☰ Vue liste' : '↔ Jour par jour'); bmode.type = 'button';
    bmode.title = modeJour ? 'Revenir à la liste des jours' : 'Afficher un jour à la fois, en glissant à gauche ou à droite';
    bmode.addEventListener('click', function () { modeJour = !modeJour; store('vm-modejour', modeJour ? '1' : ''); rendre(); });
    outils.appendChild(bmode);
    var lg = el('details', 'legende-d'); lg.appendChild(el('summary', '', 'légende'));
    var lgc = el('div', 'legende');
    [['#b39ddb', 'Réunion de groupe'], ['#3f51b5', 'Protocole, inauguration'], ['#039be5', 'Commission'], ['#e67c73', 'Réunion de quartier'], ['#e08a1e', 'Association'], ['#e00000', 'Militant'], ['#a9874f', 'Culture'], ['#0b8043', 'Conférence, café-débat'], ['#fff', 'Mairie']].forEach(function (x) {
      var s = el('span'); var i = el('i'); i.style.background = x[0]; if (x[0] === '#fff') i.style.boxShadow = 'inset 0 0 0 1px #999'; s.appendChild(i); s.appendChild(document.createTextNode(x[1])); lgc.appendChild(s);
    });
    lg.appendChild(lgc); // légende retirée de la barre (24/11)
    // Ordinateur : boutons regroupés, « Agenda de … » exactement au centre
    if (grandEcran()) {
      var og = el('div', 'og og-g'), oc = el('div', 'og og-c'), od = el('div', 'og og-d');
      og.appendChild(wrap); oc.appendChild(tl); // « Agenda de … » descend sur la 2e ligne, à côté de Grille / Liste
      od.appendChild(pw); od.appendChild(paw);
      outils.textContent = ''; outils.classList.add('outils-3'); outils.appendChild(og); outils.appendChild(oc); outils.appendChild(od);
    }
    v.appendChild(outils);

    // Ordinateur : choix du format (grille 3 jours ou liste comme avant), aussi pour « Agenda de … »
    if (grandEcran()) {
      var fmt = el('div', 'g3-format'); fmt.setAttribute('role', 'group'); fmt.setAttribute('aria-label', 'Format de l\'agenda');
      [['grille', '▦ Grille 3 jours'], ['liste', '☰ Liste']].forEach(function (f) {
        var bf = el('button', formatAg === f[0] ? 'on' : '', f[1]); bf.type = 'button'; bf.setAttribute('aria-pressed', formatAg === f[0] ? 'true' : 'false');
        bf.addEventListener('click', function () { formatAg = f[0]; rendre(); });
        fmt.appendChild(bf);
      });
      var l2 = el('div', 'ag-ligne2'); if (mw && mw.parentNode !== outils) l2.appendChild(mw); l2.appendChild(fmt); v.appendChild(l2);
    }
    // Ordinateur : vue « 3 jours » avec les heures à gauche (flèches pour avancer ou reculer)
    if (grandEcran() && formatAg === 'grille') {
      if (jourChoisi) { debut3 = jourChoisi; jourChoisi = ''; }
      if (monAgenda) v.appendChild(barreMonAgenda(lundi(new Date())));
      if (presElus) v.appendChild(el('div', 'pres-elus-titre', 'Présences élus · rendez-vous où au moins un·e élu·e est présent·e ou peut-être'));
      v.appendChild(grilleTroisJours()); return;
    }

    // Un jour choisi dans le calendrier : on l'affiche en premier
    if (jourChoisi) {
      var evsJ = D.evenements.filter(function (e) { return enCours(e, jourChoisi) && (filtre === 'tout' || TYPES[typeDe(e)].g === filtre || TYPES[typeDe(e)].g === 'majo'); });
      var zc = el('div', 'jour-choisi');
      var ret = el('button', 'bt-retour', '✕ Fermer ce jour'); ret.type = 'button';
      ret.addEventListener('click', function () { jourChoisi = ''; rendre(); });
      zc.appendChild(ret); zc.appendChild(blocJour(jourChoisi, evsJ)); v.appendChild(zc);
    }

    var debut = lundi(new Date()), fin = ajout(new Date(), monAgenda || presElus ? 180 : 31), finSem1 = ajout(debut, 6);
    if (monAgenda) v.appendChild(barreMonAgenda(debut));
    if (presElus) v.appendChild(el('div', 'pres-elus-titre', 'Présences élus · rendez-vous où au moins un·e élu·e est présent·e ou peut-être'));
    var parJour = {};
    sansDoublons(D.evenements).forEach(function (e) {
      var g = TYPES[typeDe(e)].g;
      if (monAgenda && !(D.presences[e.id] || {})[moi]) return;
      if (presElus && !aDesPresences(e)) return;
      if (filtre !== 'tout' && g !== filtre) return;
      var k = e.date; if (k < cle(debut) || k > cle(fin)) { if (!(e.date_fin && e.date < cle(debut) && e.date_fin >= cle(debut))) return; k = cle(debut); }
      (parJour[k] = parJour[k] || []).push(e);
    });
    var dimanche = new Date().getDay() === 0, ouverte = dimanche ? cle(ajout(debut, 7)) : cle(debut);
    var jours = Object.keys(parJour).sort();
    if (!jours.length) { v.appendChild(el('p', 'vide', monAgenda || presElus ? 'Aucune présence cochée pour l\'instant : cochez « Présent·e » ou « Peut-être » sur les événements de l\'agenda.' : 'Aucun rendez-vous dans cette sélection.')); return; }
    var groupes = {};
    jours.forEach(function (k) { var s = cle(lundi(dDe(k))); (groupes[s] = groupes[s] || []).push(k); });
    Object.keys(groupes).sort().forEach(function (s, i) {
      var lu = dDe(s), di = ajout(lu, 6);
      var lib = (i === 0 && s === cle(debut) ? 'Cette semaine' : 'Semaine du ' + lu.getDate()) + (i === 0 && s === cle(debut) ? ' → ' + lu.getDate() : '') + (lu.getMonth() !== di.getMonth() ? ' ' + MC[lu.getMonth()] : '') + ' au ' + di.getDate() + ' ' + MC[di.getMonth()];
      var cont;
      if (dimanche && s === cle(debut)) {
        // le dimanche, la semaine qui s'achève passe en petit menu gris replié
        cont = el('details', 'sem-prec'); var sp = el('summary'); sp.appendChild(el('b', '', 'Semaine précédente ')); sp.appendChild(el('span', '', lu.getDate() + ' → ' + di.getDate() + ' ' + MC[di.getMonth()]));
        cont.appendChild(sp); groupes[s].forEach(function (k) { cont.appendChild(blocJour(k, parJour[k])); }); v.appendChild(cont); return;
      }
      if (s === ouverte) { cont = el('div', 'sem-1'); } // semaine en cours : directement les jours, sans titre
      else { cont = el('details', 'sem'); if (monAgenda || presElus) cont.open = true; var sm = el('summary'); var sd = el('div', 'semaine', lib); sd.appendChild(el('span', '', groupes[s].length + ' jour' + (groupes[s].length > 1 ? 's' : ''))); rondSemaine(sd, s); sm.appendChild(sd); cont.appendChild(sm); }
      var prec = null, nPrec = 0, grilleJ = el('div', 'jours-g');
      groupes[s].forEach(function (k) {
        var j = blocJour(k, parJour[k]);
        if (k < AUJ) {
          if (!prec) { prec = el('details', 'prec'); var ps = el('summary'); ps.appendChild(el('b', '', 'Jours précédents ')); ps.appendChild(el('span', 'pd')); prec.appendChild(ps); cont.appendChild(prec); prec._d1 = k; }
          prec.appendChild(j); nPrec++;
          prec.querySelector('.pd').textContent = (nPrec > 1 ? JC[dDe(prec._d1).getDay()] + ' ' + dDe(prec._d1).getDate() + ' → ' : '') + JC[dDe(k).getDay()] + ' ' + courte(k);
        } else { j.setAttribute('data-k', k); grilleJ.appendChild(j); }
      });
      cont.appendChild(grilleJ); carrousel(grilleJ);
      v.appendChild(cont);
    });
  }
  // Règle de mise en avant, chaque jour :
  // en premier les réunions publiques de quartier, commissions, protocole, réunion de groupe,
  // et tout événement où au moins une personne est notée présente ou peut-être.
  // Le reste est enroulé, plus discret ; les événements mairie (veille du site) tout en bas, en blanc.
  var PRIORITAIRES = { 'Réunion de groupe': 1, 'Protocole': 1, 'Cérémonie': 1, 'Inauguration': 1, 'Commission': 1, 'Conseil municipal': 1, 'Réunion officielle': 1, 'Concertation': 1, 'Réunion publique': 1 };
  function aPresence(e) { var p = D.presences[e.id]; return !!(p && Object.keys(p).length); }
  function enAvant(e) { return !!PRIORITAIRES[e.type] || (e.type === 'Laïcité' && !e.date_fin) || aPresence(e); }
  // Thèmes enroulés, dans cet ordre (les événements mairie tout en bas)
  var THEMES = [
    ['Culture', ['Culture'], 'mini-cult'],
    ['Conférences et débats', ['Conférence', 'Café-débat'], 'mini-conf'],
    ['Associations', ['Association de quartier', 'Vie associative'], 'mini-asso'],
    ['🇫🇷 Semaines de la laïcité : expositions', ['Laïcité'], 'mini-laic'],
    ['Militant', ['Militant'], 'mini-mili'],
    ['Institutionnel', ['Institutionnel', 'Autre'], 'mini-inst'],
    ['Événements mairie', ['Mairie'], 'mini-mairie']
  ];
  function rangerJour(evs, c, toutOuvert) {
    var haut = evs.filter(enAvant), reste = evs.filter(function (e) { return !enAvant(e); });
    var eg = el('div', 'ev-g'); haut.forEach(function (e) { eg.appendChild(carteEv(e)); }); if (haut.length) c.appendChild(eg);
    THEMES.forEach(function (th) {
      var its = reste.filter(function (e) { return th[1].indexOf(typeDe(e)) >= 0; }); if (!its.length) return;
      var d = el('details', 'mini ' + th[2]); d.open = toutOuvert;
      var sm = el('summary'); var pt = el('i', 'pt'); pt.style.background = TYPES[th[1][0]].c; sm.appendChild(pt);
      sm.appendChild(document.createTextNode(th[0] + ' · ' + its.length)); d.appendChild(sm);
      its.forEach(function (e) { d.appendChild(carteEv(e)); }); c.appendChild(d);
    });
  }
  // Agenda du maire et de la majorité : petit bloc enroulé
  // Agenda du maire et de la majorité : petit bouton 👁 dans la barre du jour, qui ouvre la liste juste en dessous
  // ---------- Agenda du maire et de la majorité : petits ronds « story » ----------
  function estMaire(e) { return /maire|moudenc/i.test((e.qui || '') + ' ' + (e.source || '')); }
  function majoDu(debutK, finK) {
    return D.evenements.filter(function (e) { return TYPES[typeDe(e)].g === 'majo' && e.date >= debutK && e.date <= finK; })
      .sort(function (a, b) { return (a.date + (a.heure || '99')).localeCompare(b.date + (b.heure || '99')); });
  }
  function rondStory(slides, titre, depart) {
    var b = el('button', 'story-rond'); b.type = 'button'; b.title = titre; b.setAttribute('aria-label', titre);
    var si = el('span', 'story-in'); var lg = el('img'); lg.src = 'logo-aimer-toulouse.png'; lg.alt = ''; si.appendChild(lg); b.appendChild(si);
    b.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); ouvrirStory(slides, depart || 0); });
    return b;
  }
  function blocMajo(majo, barre, k) {
    if (!majo.length) return;
    barre.classList.add('avec-story');
    barre.appendChild(rondStory([{ k: k, evs: majo }], 'Agenda du maire et de la majorité'));
  }
  function rondSemaine(zone, lundiK) {
    if (monAgenda || presElus || filtre !== 'tout') return;
    var fin = cle(ajout(dDe(lundiK), 6)), evs = majoDu(lundiK, fin); if (!evs.length) return;
    var parJ = {}; evs.forEach(function (e) { (parJ[e.date] = parJ[e.date] || []).push(e); });
    var slides = Object.keys(parJ).sort().map(function (k) { return { k: k, evs: parJ[k] }; });
    var dep = 0; slides.forEach(function (x, i) { if (x.k <= AUJ) dep = i; });
    var r = rondStory(slides, 'La semaine du maire et de la majorité', dep); r.classList.add('sem'); zone.appendChild(r);
  }
  function ouvrirStory(slides, i0) {
    // Sur ordinateur, la semaine entière s'affiche sur une seule page qu'on fait défiler
    var pageUnique = !MOBILE.matches && slides.length > 1;
    if (pageUnique) { slides = [{ semaine: slides }]; i0 = 0; }
    var idx = i0, ov = el('div', 'story'), boite = el('div', 'story-boite');
    var barres = el('div', 'story-barres'), tete = el('div', 'story-tete'), corps = el('div', 'story-corps');
    slides.forEach(function () { var x = el('i'); x.appendChild(el('b')); barres.appendChild(x); });
    var av = el('span', 'story-av'), avi = el('img'); avi.src = 'logo-aimer-toulouse.png'; avi.alt = 'Aimer Toulouse'; av.appendChild(avi); var tt = el('div', 'story-tt'), x = el('button', 'story-x', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Fermer');
    tete.appendChild(av); tete.appendChild(tt); tete.appendChild(x);
    if (pageUnique) boite.classList.add('page'); boite.appendChild(barres); boite.appendChild(tete); boite.appendChild(corps); ov.appendChild(boite); document.body.appendChild(ov);
    document.documentElement.classList.add('story-ouverte');
    requestAnimationFrame(function () { ov.classList.add('vis'); });
    function liste(titre, evs, maire) {
      if (!evs.length) return;
      var z = el('div', 'story-bloc' + (maire ? ' maire' : '')); z.appendChild(el('h3', '', titre));
      evs.forEach(function (e) {
        var li = el('div', 'story-li'); li.appendChild(el('span', 'story-h', hFmt(e.heure) || '—'));
        var tx = el('div'); if (!maire && e.qui) tx.appendChild(el('b', '', e.qui));
        tx.appendChild(el('span', 'story-titre', e.titre));
        if (e.lieu) tx.appendChild(el('span', 'story-lieu', '📍 ' + e.lieu));
        if (e.details) tx.appendChild(el('span', 'story-det', e.details));
        li.appendChild(tx); z.appendChild(li);
      });
      corps.appendChild(z);
    }
    function montrer() {
      var sl = slides[idx]; corps.textContent = ''; corps.scrollTop = 0;
      if (sl.semaine) {
        var d1 = lundi(dDe(sl.semaine[0].k)), d2 = ajout(d1, 6);
        tt.innerHTML = ''; tt.appendChild(el('b', '', 'Maire et majorité')); tt.appendChild(el('span', 'sem', 'Semaine du ' + d1.getDate() + (d1.getMonth() !== d2.getMonth() ? ' ' + MOIS[d1.getMonth()] : '') + ' au ' + d2.getDate() + ' ' + MOIS[d2.getMonth()]));
        barres.hidden = true;
        sl.semaine.forEach(function (j) {
          var dj = dDe(j.k), h = el('h2', 'story-jour' + (j.k === AUJ ? ' auj' : ''), JOURS[dj.getDay()] + ' ' + dj.getDate() + ' ' + MOIS[dj.getMonth()]); corps.appendChild(h);
          liste('🏛️ Le maire, Jean-Luc Moudenc', j.evs.filter(estMaire), true);
          liste('👥 Les élu·es de la majorité', j.evs.filter(function (e) { return !estMaire(e); }), false);
        });
        var a = corps.querySelector('.story-jour.auj'); if (a) setTimeout(function () { corps.scrollTop = a.offsetTop - corps.offsetTop - 4; }, 30);
        return;
      }
      var d = dDe(sl.k);
      tt.innerHTML = ''; tt.appendChild(el('b', '', 'Maire et majorité')); tt.appendChild(el('span', '', JOURS[d.getDay()] + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()]));
      [].forEach.call(barres.children, function (b, n) { b.className = n < idx ? 'vu' : n === idx ? 'on' : ''; });
      liste('🏛️ Le maire, Jean-Luc Moudenc', sl.evs.filter(estMaire), true);
      liste('👥 Les élu·es de la majorité', sl.evs.filter(function (e) { return !estMaire(e); }), false);
      if (!corps.children.length) corps.appendChild(el('p', 'story-vide', 'Rien d\'annoncé ce jour-là.'));
      if (slides.length > 1) corps.appendChild(el('p', 'story-aide', idx < slides.length - 1 ? 'Touchez à droite pour le jour suivant →' : 'Fin de la semaine'));
    }
    function fermer() { ov.classList.remove('vis'); ov.classList.add('sort'); document.documentElement.classList.remove('story-ouverte'); document.removeEventListener('keydown', clav); setTimeout(function () { ov.remove(); }, 260); }
    function aller(n) { if (n < 0) return; if (n >= slides.length) { fermer(); return; } idx = n; montrer(); }
    function clav(e) { if (e.key === 'Escape') fermer(); else if (e.key === 'ArrowRight') aller(idx + 1); else if (e.key === 'ArrowLeft') aller(idx - 1); }
    document.addEventListener('keydown', clav);
    x.addEventListener('click', function (e) { e.stopPropagation(); fermer(); });
    ov.addEventListener('click', function (e) { if (e.target === ov) fermer(); });
    // Toucher à gauche / à droite pour changer de jour ; glisser vers le bas pour fermer, comme une story
    var y0 = null, x0 = 0, dy = 0, dx = 0, t0 = 0;
    boite.addEventListener('touchstart', function (e) { y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; dy = 0; dx = 0; t0 = Date.now(); boite.style.transition = 'none'; }, { passive: true });
    boite.addEventListener('touchmove', function (e) {
      if (y0 === null) return; dy = e.touches[0].clientY - y0; dx = e.touches[0].clientX - x0;
      if (dy > 0 && dy > Math.abs(dx) && corps.scrollTop <= 0) { boite.style.transform = 'translateY(' + dy + 'px) scale(' + Math.max(.85, 1 - dy / 1500) + ')'; ov.style.background = 'rgba(10,30,20,' + Math.max(.2, .82 - dy / 600) + ')'; }
    }, { passive: true });
    boite.addEventListener('touchend', function () {
      boite.style.transition = ''; ov.style.background = '';
      if (dy > 110 && dy > Math.abs(dx)) { fermer(); y0 = null; return; }
      boite.style.transform = '';
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) aller(idx + (dx < 0 ? 1 : -1));
      y0 = null;
    });
    boite.addEventListener('click', function (e) {
      if (e.target.closest('.story-x') || slides.length < 2) return;
      var r = boite.getBoundingClientRect(); if (e.clientX - r.left > r.width * 0.35) aller(idx + 1); else aller(idx - 1);
    });
    montrer();
    // Première ouverture sur téléphone : une flèche et un geste éphémères montrent le sens
    if (slides.length > 1 && MOBILE.matches && store('vm-story-aide') !== '1') {
      store('vm-story-aide', '1');
      var h = el('div', 'story-hint'); h.appendChild(el('span', 'story-hint-main', '👆')); h.appendChild(el('span', 'story-hint-fl', '←'));
      h.appendChild(el('span', 'story-hint-txt', 'Glissez pour le jour suivant'));
      boite.appendChild(h); setTimeout(function () { h.remove(); }, 2600);
    }
  }
  // Si une présence fait monter ou descendre un événement, on réaffiche (en gardant la position)
  var signature = '';
  function sigPresences() { return Object.keys(D.presences).filter(function (k) { return Object.keys(D.presences[k] || {}).length; }).sort().join(','); }
  // On ne réaffiche plus la page au moment du clic (ça refermait les semaines et faisait sauter l'écran) :
  // l'événement coché remontera en haut de sa journée au prochain affichage (changement d'onglet, rechargement).
  function verifierRangement() { signature = sigPresences(); }
  // ---------- Téléphone, en option : les jours d'une semaine en carrousel (glisser à gauche / à droite) ----------
  var MOBILE = window.matchMedia('(max-width:700px)');
  var modeJour = store('vm-modejour') === '1';
  function carrousel(g) {
    if (!modeJour || !MOBILE.matches || g.children.length < 2) return;
    var jours = [].slice.call(g.children), piste = el('div', 'car-piste');
    jours.forEach(function (j) { piste.appendChild(j); });
    g.appendChild(piste); g.classList.add('carrousel');
    var nav = el('div', 'car-nav'), puces = [], idx = 0;
    jours.forEach(function (j, i) {
      var k = j.getAttribute('data-k'), d = dDe(k);
      var b = el('button', 'car-puce', JC[d.getDay()] + ' ' + d.getDate()); b.type = 'button';
      if (k === AUJ) b.classList.add('auj');
      b.addEventListener('click', function () { aller(i, true); });
      nav.appendChild(b); puces.push(b);
    });
    g.parentNode.insertBefore(nav, g);
    function hauteur() { var h = jours[idx].offsetHeight; if (h) g.style.height = h + 'px'; }
    function aller(i, anim) {
      idx = Math.max(0, Math.min(jours.length - 1, i));
      piste.style.transition = anim ? 'transform .32s cubic-bezier(.22,.8,.3,1)' : 'none';
      piste.style.transform = 'translateX(' + (-idx * 100) + '%)';
      puces.forEach(function (p, n) { p.classList.toggle('on', n === idx); });
      var p = puces[idx]; nav.scrollTo({ left: p.offsetLeft - nav.clientWidth / 2 + p.offsetWidth / 2, behavior: anim ? 'smooth' : 'auto' });
      hauteur();
    }
    // Geste au doigt : suit le doigt, puis se cale sur le jour suivant ou précédent
    var x0, y0, t0, dx, sens;
    g.addEventListener('touchstart', function (e) { if (e.touches.length !== 1) return; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now(); dx = 0; sens = ''; }, { passive: true });
    g.addEventListener('touchmove', function (e) {
      if (x0 == null) return;
      var mx = e.touches[0].clientX - x0, my = e.touches[0].clientY - y0;
      if (!sens) { if (Math.abs(mx) < 8 && Math.abs(my) < 8) return; sens = Math.abs(mx) > Math.abs(my) ? 'h' : 'v'; }
      if (sens !== 'h') return;
      e.preventDefault(); dx = mx;
      if ((idx === 0 && dx > 0) || (idx === jours.length - 1 && dx < 0)) dx = dx / 3; // résistance aux extrémités
      piste.style.transition = 'none';
      piste.style.transform = 'translateX(calc(' + (-idx * 100) + '% + ' + dx + 'px))';
    }, { passive: false });
    g.addEventListener('touchend', function () {
      if (x0 == null) return; x0 = null;
      if (sens !== 'h') return;
      var rapide = Math.abs(dx) > 30 && Date.now() - t0 < 250;
      if (dx < -g.clientWidth * 0.2 || (rapide && dx < 0)) aller(idx + 1, true);
      else if (dx > g.clientWidth * 0.2 || (rapide && dx > 0)) aller(idx - 1, true);
      else aller(idx, true);
    });
    if (window.ResizeObserver) { var ro = new ResizeObserver(hauteur); jours.forEach(function (j) { ro.observe(j); }); }
    setTimeout(function () { aller(0, false); }, 0);
  }
  function blocJour(k, evs) {
    var d = dDe(k), j = el('section', 'jour' + (k === AUJ ? ' auj' : ''));
    var t = el('div', 'jour-tete'); t.appendChild(el('b', '', JOURS[d.getDay()] + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()]));
    if (k === AUJ) t.appendChild(el('em', '', 'AUJOURD\'HUI'));
    t.querySelector('b').appendChild(btCopie(function () {
      var liste = evs.filter(function (e) { return TYPES[typeDe(e)].g !== 'majo' && (filtre === 'tout' || TYPES[typeDe(e)].g === filtre); }).sort(function (a, b) { return (a.heure || '99').localeCompare(b.heure || '99'); });
      return JOURS[d.getDay()].toUpperCase() + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()].toUpperCase() + '\n\n' + liste.map(function (e) { return '• ' + texteEv(e, false).replace(/\n/g, '\n  '); }).join('\n');
    }, 'Copier la journée'));
    j.appendChild(t);
    var c = el('div', 'jour-corps');
    var majo = evs.filter(function (e) { return TYPES[typeDe(e)].g === 'majo'; });
    rangerJour(evs.filter(function (e) { return TYPES[typeDe(e)].g !== 'majo'; }), c, filtre !== 'tout');
    if (filtre === 'tout' && !monAgenda && !presElus) blocMajo(majo, t, k);
    if (!c.childNodes.length) c.appendChild(el('p', 'vide', '—'));
    j.appendChild(c);
    return j;
  }

  // ---------- Vue : Quartiers ----------
  var SECTEURS = {
    'Centre': ['Capitole', 'Arnaud-Bernard', 'Carmes', 'Amidonniers', 'Compans-Caffarelli', 'Brouardel', 'Les Chalets', 'Bayard', 'Belfort', 'Saint-Aubin', 'Dupuy', 'Matabiau', 'Roquelaine'],
    'Rive gauche': ['Saint-Cyprien', 'Croix-de-Pierre', 'Route d\'Espagne', 'Fontaine-Lestang', 'Arènes', 'Bagatelle', 'Papus', 'Tabar', 'Bordelongue', 'Mermoz', 'La Faourette', 'Casselardit', 'Fontaines-Garonne', 'Cartoucherie', 'TOEC'],
    'Nord': ['Minimes', 'Barrière de Paris', 'Ponts-Jumeaux', 'La Vache', 'Sept Deniers', 'Ginestous-Sesquières', 'Lalande', 'Trois Cocus', 'Borderouge', 'Croix-Daurade', 'Paléficat', 'Grand Selve'],
    'Est': ['Lapujade', 'Bonnefoy', 'Périole', 'Marengo', 'La Colonne', 'Jolimont', 'Soupetard', 'Roseraie', 'Gloire', 'Gramont', 'Amouroux', 'Bonhoure', 'Guilheméry', 'Château de l\'Hers', 'Limayrac', 'Côte Pavée'],
    'Sud-Est': ['Pont des Demoiselles', 'Ormeau', 'Montaudran', 'La Terrasse', 'Malepère', 'Rangueil', 'Sauzelong', 'Jules-Julien', 'Pech-David', 'Pouvourville', 'Saint-Michel', 'Saint-Agne', 'Empalot', 'Le Busca', 'Île du Ramier', 'Monplaisir'],
    'Ouest': ['Arènes Romaines', 'Ancely', 'Saint-Martin-du-Touch', 'Purpan', 'Lardenne', 'Pradettes', 'Basso-Cambo', 'Mirail-Université', 'Mirail', 'Reynerie', 'Bellefontaine', 'Saint-Simon', 'Lafourguette', 'Oncopole', 'Héraklès']
  };
  function secteurDuQuartier(q) { var n = norm(q); for (var s in SECTEURS) { if (SECTEURS[s].some(function (x) { return n.indexOf(norm(x)) > -1; })) return s; } return ''; }
  function correspond(texte, q) { var a = norm(texte), b = norm(q); return a && b && (a.indexOf(b) > -1 || b.indexOf(a) > -1); }
  function vueQuartiers(v) {
    var sel = el('div', 'selecteurs bloc');
    var ls = el('label', '', 'Secteur'), ss = el('select'); ls.appendChild(ss);
    var lq = el('label', '', 'Quartier'), sq = el('select'); lq.appendChild(sq);
    var o = el('option', '', 'Tous les secteurs'); o.value = ''; ss.appendChild(o);
    Object.keys(SECTEURS).forEach(function (s) { var x = el('option', '', s); x.value = s; if (s === selQ.s) x.selected = true; ss.appendChild(x); });
    var oq = el('option', '', 'Tous les quartiers'); oq.value = ''; sq.appendChild(oq);
    Object.keys(SECTEURS).forEach(function (s) {
      if (selQ.s && s !== selQ.s) return;
      var g = el('optgroup'); g.label = s;
      SECTEURS[s].forEach(function (q) { var x = el('option', '', q); x.value = q; if (q === selQ.q) x.selected = true; g.appendChild(x); }); sq.appendChild(g);
    });
    ss.addEventListener('change', function () { selQ.s = ss.value; selQ.q = ''; store('vm-sec', selQ.s); store('vm-q', ''); rendre(); });
    sq.addEventListener('change', function () { selQ.q = sq.value; if (selQ.q && !selQ.s) selQ.s = secteurDuQuartier(selQ.q); store('vm-q', selQ.q); store('vm-sec', selQ.s); rendre(); });
    sel.appendChild(ls); sel.appendChild(lq); v.appendChild(sel);

    // Tout ce qui se passe dans les quartiers : événements de l'agenda avec un quartier
    // (sauf majorité et réceptions au Capitole) + rendez-vous annoncés par les associations
    function filtreLieu(q, sec) {
      if (selQ.q) return correspond(q, selQ.q) || norm(q).indexOf(norm(selQ.q)) > -1;
      if (selQ.s) return (sec || secteurDuQuartier(q)) === selQ.s;
      return true;
    }
    var rdvQ = [];
    D.evenements.forEach(function (e) {
      var g = TYPES[typeDe(e)].g;
      if (g === 'majo' || !e.quartier || (g === 'proto' && /capitole/i.test(e.quartier))) return;
      if (!filtreLieu(e.quartier)) return;
      rdvQ.push({ date: e.date, fin: e.date_fin, heure: e.heure, titre: e.titre, quartier: e.quartier, secteur: secteurDuQuartier(e.quartier), lieu: e.lieu, lien: e.lien, coul: TYPES[typeDe(e)].c, type: e.type, ev: e });
    });
    D.quartiers.forEach(function (it) {
      if (it.categorie !== 'Association' || !filtreLieu(it.quartier, it.secteur)) return;
      rdvQ.push({ date: it.date, heure: it.heure, titre: it.titre, quartier: it.quartier, secteur: it.secteur || secteurDuQuartier(it.quartier), lieu: '', lien: it.lien, coul: '#e08a1e', type: 'Association', texte: it.texte, source: it.source });
    });
    rdvQ.sort(function (x, y) { return (x.date + (x.heure || '99')).localeCompare(y.date + (y.heure || '99')); });
    function ce(x, k) { return x.date === k || (x.fin && x.date < k && x.fin >= k); }

    // Une ligne compacte ; on la déroule pour voir le détail et cocher sa présence
    function ligneQ(x, avecQuartier) {
      var d = el('details', 'lq'); d.style.setProperty('--c', x.coul);
      var sm = el('summary');
      sm.appendChild(el('span', 'lq-h', x.heure ? hFmt(x.heure) : '—'));
      var t = el('span', 'lq-t', x.titre); sm.appendChild(t);
      if (avecQuartier && x.quartier) sm.appendChild(el('span', 'lq-q', x.quartier));
      if (x.ev && aPresence(x.ev)) sm.appendChild(el('span', 'lq-p', '✓ ' + Object.keys(D.presences[x.ev.id]).length));
      d.appendChild(sm);
      if (x.ev) d.appendChild(carteEv(x.ev));
      else { var c = el('div', 'item'); if (x.texte) c.appendChild(el('p', '', x.texte)); if (x.lien) { var s = el('span', 'src'); s.appendChild(lien(x.lien, x.source || 'Voir l\'annonce')); c.appendChild(s); } d.appendChild(c); }
      return d;
    }

    var nom = selQ.q || selQ.s;
    function blocAvenir(titre, sousTitre, debut, nbJours) {
      var av = el('section', 'bloc bloc-q');
      av.appendChild(el('h2', 'grand-titre', titre));
      av.appendChild(el('p', 'sous-titre', sousTitre));
      var rien = true;
      for (var i = debut; i <= nbJours; i++) {
        var k = cle(ajout(new Date(), i)), dd = dDe(k);
        var its = rdvQ.filter(function (x) { return i === debut ? ce(x, k) : x.date === k; }); if (!its.length) continue;
        rien = false;
        av.appendChild(el('div', 'jour-q', (k === AUJ ? 'Aujourd\'hui · ' : '') + JOURS[dd.getDay()] + ' ' + dd.getDate() + ' ' + MOIS[dd.getMonth()]));
        its.forEach(function (x) { av.appendChild(ligneQ(x, true)); });
      }
      if (rien) av.appendChild(el('p', 'vide', 'Rien de repéré pour l\'instant.'));
      return av;
    }
    var depuis = cle(ajout(new Date(), -31));
    // 📎 Mobilisations et doléances : épinglées en haut, 60 derniers jours
    function estDoleance(it) { return /^(dol[ée]ance|mobilisation)/i.test(it.categorie || ''); }
    var depuis60 = cle(ajout(new Date(), -60));
    var epingles = D.quartiers.filter(function (it) { return estDoleance(it) && it.date >= depuis60 && filtreLieu(it.quartier, it.secteur); })
      .sort(function (x, y) { return y.date.localeCompare(x.date); });
    if (epingles.length) {
      var ep = el('section', 'bloc bloc-q epingle');
      ep.appendChild(el('h2', 'grand-titre petit', 'Mobilisations et doléances'));
      ep.appendChild(el('p', 'sous-titre', 'ce qui remonte des habitants et des comités de quartier · ' + epingles.length));
      epingles.forEach(function (it) { ep.appendChild(carteItem(it, 'Doléance')); });
      v.appendChild(ep);
    }
    var items = D.quartiers.filter(function (it) { return !estDoleance(it) && it.date >= depuis && it.date <= AUJ && filtreLieu(it.quartier, it.secteur); })
      .sort(function (x, y) { return y.date.localeCompare(x.date); });

    if (!nom) {
      // ===== Vue d'ensemble : tous les secteurs, tous les quartiers =====
      // 1. Aujourd'hui dans les quartiers, rangé par secteur puis quartier
      var auj = el('section', 'bloc bloc-q');
      auj.appendChild(el('h2', 'grand-titre', 'Aujourd\'hui dans les quartiers'));
      auj.appendChild(el('p', 'sous-titre', JOURS[new Date().getDay()] + ' ' + new Date().getDate() + ' ' + MOIS[new Date().getMonth()]));
      var duJour = rdvQ.filter(function (x) { return ce(x, AUJ); });
      if (!duJour.length) auj.appendChild(el('p', 'vide', 'Rien de repéré aujourd\'hui dans les quartiers.'));
      var grille = el('div', 'grille-q');
      Object.keys(SECTEURS).concat(['']).forEach(function (s) {
        var its = duJour.filter(function (x) { return (x.secteur || '') === s; }); if (!its.length) return;
        var col = el('div', 'sect'); col.appendChild(el('h3', 'sect-t', s || 'Autres lieux'));
        var parQ = {}; its.forEach(function (x) { (parQ[x.quartier] = parQ[x.quartier] || []).push(x); });
        Object.keys(parQ).forEach(function (q) {
          col.appendChild(el('div', 'quart-t', q));
          parQ[q].forEach(function (x) { col.appendChild(ligneQ(x, false)); });
        });
        grille.appendChild(col);
      });
      auj.appendChild(grille); v.appendChild(auj);
      // 2. À venir dans nos quartiers : les 10 prochains jours
      v.appendChild(blocAvenir('À venir dans nos quartiers', 'les 10 prochains jours', 1, 10));
      // 3. Actualité des quartiers, enroulée par secteur
      var act = el('section', 'bloc bloc-q'); act.appendChild(el('h2', 'grand-titre petit', 'Actualité des quartiers'));
      act.appendChild(el('p', 'sous-titre', 'presse et associations, le mois écoulé · choisissez un secteur ou un quartier pour le détail'));
      Object.keys(SECTEURS).forEach(function (s) {
        var its = items.filter(function (it) { return (it.secteur || secteurDuQuartier(it.quartier)) === s; }); if (!its.length) return;
        var d = el('details', 'mini mini-sect'); d.appendChild(el('summary', '', s + ' · ' + its.length));
        its.forEach(function (it) { d.appendChild(carteItem(it, it.categorie === 'Association' ? 'Association' : 'Presse')); });
        act.appendChild(d);
      });
      if (!items.length) act.appendChild(el('p', 'vide', 'Rien de repéré ce mois-ci.'));
      v.appendChild(act);
      return;
    }

    // ===== Vue personnalisée : un secteur ou un quartier choisi =====
    // 1. Actualité · nom
    var act2 = el('section', 'bloc bloc-q');
    act2.appendChild(el('h2', 'grand-titre', 'Actualité · ' + nom));
    act2.appendChild(el('p', 'sous-titre', selQ.q ? 'quartier ' + (selQ.s ? 'du secteur ' + selQ.s : '') : 'secteur · ' + SECTEURS[selQ.s].length + ' quartiers'));
    // recherche en ligne : le quartier, ou tous les quartiers du secteur
    // Requête : quartier "Chalets" Toulouse  → les trois mots sont obligatoires (couvre « quartier des Chalets », « quartier Les Chalets »…)
    function sansArticle(q) { return q.replace(/^(Les|Le|La) /, '').replace(/^L'/, ''); }
    var termes = selQ.q ? 'quartier "' + sansArticle(selQ.q) + '" Toulouse' : 'quartier (' + SECTEURS[selQ.s].map(function (q) { return '"' + sansArticle(q) + '"'; }).join(' OR ') + ') Toulouse';
    var rz = el('div', 'rech-presse');
    var gn = lien('https://www.google.com/search?tbm=nws&tbs=qdr:w&hl=fr&gl=fr&q=' + encodeURIComponent(termes), '📰 Presse en ligne · 7 derniers jours'); gn.className = 'bt-presse';
    rz.appendChild(gn); act2.appendChild(rz);
    var presse = items.filter(function (x) { return x.categorie !== 'Association'; });
    var asso = items.filter(function (x) { return x.categorie === 'Association'; });
    [['sb-presse', 'Dans la presse · le mois écoulé', presse, 'Presse'], ['sb-asso', 'Associations, Facebook et sites de quartier', asso, 'Association']].forEach(function (z) {
      var sb = el('div', 'sb ' + z[0]); sb.appendChild(el('div', 'sb-titre', z[1]));
      if (!z[2].length) sb.appendChild(el('p', 'nb', 'Rien de repéré pour l\'instant.'));
      z[2].forEach(function (x) { sb.appendChild(carteItem(x, z[3])); });
      act2.appendChild(sb);
    });
    v.appendChild(act2);
    // 2. À venir · nom : aujourd'hui et les 30 prochains jours
    v.appendChild(blocAvenir('À venir · ' + nom, 'aujourd\'hui et les 30 prochains jours', 0, 30));
  }
  // ---------- Vue : Archives ----------
  // ---------- Vue : Archives = moteur de recherche (mois, thème, quartier, mot-clé) ----------
  var arch = { mois: '', theme: '', lieu: '', mot: '', lance: false };
  var THEMES_ARCH = [
    ['', 'Tous les thèmes'],
    ['presse', 'Actualité presse'],
    ['quartier', 'Comités de quartier et réunions publiques'],
    ['culture', 'Infos culturelles et conférences'],
    ['doleance', 'Mobilisations et doléances'],
    ['institution', 'Protocole, commissions et institutions']
  ];
  function themeDe(x) {
    if (x._t === 'actu') return 'presse';
    if (x._t === 'q') { var c = x.categorie || ''; if (/^(dol|mobil)/i.test(c)) return 'doleance'; if (c === 'Association') return 'quartier'; return 'presse'; }
    var g = TYPES[typeDe(x)].g, t = x.type || '';
    if (g === 'culture') return 'culture';
    if (g === 'quartier') return 'quartier';
    if (g === 'majo') return 'majo';
    if (/militant/i.test(t)) return 'militant';
    return 'institution';
  }
  function vueArchives(v) {
    var tout = [].concat(
      D.actus.map(function (x) { return Object.assign({ _t: 'actu' }, x); }),
      D.quartiers.map(function (x) { return Object.assign({ _t: 'q' }, x); }),
      D.evenements.map(function (x) { return Object.assign({ _t: 'ev' }, x); })
    ).filter(function (x) { return x.date; });
    var mois = {}; tout.forEach(function (x) { if (x.date <= AUJ) mois[x.date.slice(0, 7)] = 1; });
    var liste = Object.keys(mois).sort().reverse();

    var bx = el('section', 'bloc bloc-q moteur');
    bx.appendChild(el('h2', 'grand-titre petit', 'Rechercher dans les archives'));
    bx.appendChild(el('p', 'sous-titre', 'toute la veille enregistrée : presse, quartiers, Facebook, agenda'));
    var g = el('div', 'selecteurs');
    function choix(label, opts, val, cb) {
      var l = el('label', '', label), s = el('select'); l.appendChild(s);
      opts.forEach(function (o) {
        if (o.groupe) { var og = document.createElement('optgroup'); og.label = o.groupe; o.items.forEach(function (it) { var op = el('option', '', it[1]); op.value = it[0]; if (it[0] === val) op.selected = true; og.appendChild(op); }); s.appendChild(og); return; }
        var op = el('option', '', o[1]); op.value = o[0]; if (o[0] === val) op.selected = true; s.appendChild(op);
      });
      s.addEventListener('change', function () { cb(s.value); });
      g.appendChild(l); return s;
    }
    choix('Mois', [['', 'Tous les mois']].concat(liste.map(function (m) { var p = m.split('-'); return [m, MOIS[+p[1] - 1] + ' ' + p[0]]; })), arch.mois, function (x) { arch.mois = x; });
    choix('Thème', THEMES_ARCH, arch.theme, function (x) { arch.theme = x; });
    var optsLieu = [['', 'Tous les quartiers']];
    optsLieu.push({ groupe: 'Secteurs', items: Object.keys(SECTEURS).map(function (s) { return ['s:' + s, 'Secteur ' + s]; }) });
    Object.keys(SECTEURS).forEach(function (s) { optsLieu.push({ groupe: s, items: SECTEURS[s].map(function (q) { return ['q:' + q, q]; }) }); });
    choix('Quartier ou secteur', optsLieu, arch.lieu, function (x) { arch.lieu = x; });
    var lm = el('label', '', 'Mot-clé (facultatif)'), im = el('input'); im.type = 'search'; im.placeholder = 'ex. vélo, Bordeblanche, crèche…'; im.value = arch.mot; lm.appendChild(im); g.appendChild(lm);
    bx.appendChild(g);
    var go = el('button', 'bt-presse bt-loupe', '🔍 Rechercher'); go.type = 'button';
    function lancer() { arch.mot = im.value.trim(); arch.lance = true; rendre(); }
    go.addEventListener('click', lancer);
    im.addEventListener('keydown', function (e) { if (e.key === 'Enter') lancer(); });
    var cz = el('div', 'rech-presse'); cz.appendChild(go); bx.appendChild(cz);
    v.appendChild(bx);
    if (!arch.lance) { v.appendChild(el('p', 'vide', 'Choisissez vos critères puis appuyez sur 🔍 Rechercher.')); return; }

    // filtrage
    var mots = norm(arch.mot).split(/\s+/).filter(Boolean);
    var res = tout.filter(function (x) {
      if (arch.mois && x.date.slice(0, 7) !== arch.mois) return false;
      var th = themeDe(x);
      if (arch.theme) { if (th !== arch.theme) return false; }
      else if (th === 'majo') return false;
      if (arch.lieu) {
        var q = x.quartier || '', sec = x.secteur || secteurDuQuartier(q);
        if (arch.lieu.indexOf('s:') === 0) { if (sec !== arch.lieu.slice(2)) return false; }
        else { var nq = arch.lieu.slice(2); if (!(correspond(q, nq) || norm(q).indexOf(norm(nq)) > -1)) return false; }
      }
      if (mots.length) { var h = norm([x.titre, x.texte, x.details, x.lieu, x.quartier, x.source, x.qui].join(' ')); if (!mots.every(function (m) { return h.indexOf(m) > -1; })) return false; }
      return true;
    }).sort(function (a, b) { return (b.date + (b.heure || '')).localeCompare(a.date + (a.heure || '')); });

    var rz = el('section', 'bloc');
    rz.appendChild(el('h2', 'h2', res.length + ' résultat' + (res.length > 1 ? 's' : '')));
    if (!res.length) rz.appendChild(el('p', 'vide', 'Aucun résultat avec ces critères. Essayez « Tous les mois » ou un thème plus large.'));
    var max = 150;
    res.slice(0, max).forEach(function (x) {
      if (x._t === 'ev') { rz.appendChild(carteEv(x, true)); return; }
      if (x._t === 'actu') { var c = carteActu(x); c.insertBefore(el('span', 'dt', courte(x.date) + ' '), c.firstChild); rz.appendChild(c); return; }
      rz.appendChild(carteItem(x, /^(dol|mobil)/i.test(x.categorie || '') ? 'Doléance' : x.categorie));
    });
    if (res.length > max) rz.appendChild(el('p', 'nb', 'Seuls les ' + max + ' plus récents sont affichés : affinez la recherche.'));
    v.appendChild(rz);
  }
  function vueRecherche(v) {
    var b = el('div', 'bloc recherche'); var i = el('input'); i.type = 'search'; i.placeholder = 'Un quartier, un mot, un nom…'; i.value = recherche; b.appendChild(i); v.appendChild(b);
    var res = el('div'); v.appendChild(res);
    function chercher() {
      recherche = i.value; res.textContent = '';
      var m = norm(recherche.trim()); if (m.length < 2) { res.appendChild(el('p', 'vide', 'Tapez au moins deux lettres.')); return; }
      var ok = function (x) { return norm([x.titre, x.texte, x.details, x.quartier, x.lieu, x.qui, x.source].join(' ')).indexOf(m) > -1; };
      var tout = [];
      D.evenements.filter(ok).forEach(function (x) { tout.push({ d: x.date, n: carteEv(x, true) }); });
      D.actus.filter(ok).forEach(function (x) { var c = carteActu(x); c.insertBefore(el('span', 'dt', courte(x.date) + ' '), c.firstChild); tout.push({ d: x.date, n: c }); });
      D.quartiers.filter(ok).forEach(function (x) { tout.push({ d: x.date, n: carteItem(x, x.categorie) }); });
      tout.sort(function (a, c) { return c.d.localeCompare(a.d); });
      res.appendChild(el('p', 'nb', tout.length + ' résultat' + (tout.length > 1 ? 's' : '')));
      var bl = el('div', 'bloc'); tout.slice(0, 150).forEach(function (x) { bl.appendChild(x.n); }); if (tout.length) res.appendChild(bl);
    }
    var t; i.addEventListener('input', function () { clearTimeout(t); t = setTimeout(chercher, 200); });
    chercher(); setTimeout(function () { i.focus(); }, 50);
  }

  // ---------- Rendu ----------
  // ---------- Sondage de date (onglet « Sondage ») ----------
  var SONDAGE = {
    id: 'reunion-com-janv27', titre: 'Réunion communication interne et externe du groupe',
    texte: 'Trouvons une date pour notre réunion sur la communication interne et externe du groupe, en janvier (du 4 au 30). Pour chaque créneau, répondez : Oui, « Ça ne m\'arrange pas, mais je me libérerai » ou Non.',
    du: '2027-01-04', au: '2027-01-30', soir: '18:30',
    sauf: ['2027-01-08'],          // dates retirées du sondage (les 9 et 10 sont un week-end)
    samedis: { '2027-01-16': '18:30', '2027-01-30': '09:30' }, // seuls samedis proposés, avec leur horaire
    // Dates impossibles : affichées grisées avec la raison, sans réponse possible
    exclus: {}
  };
  // Modèle du sondage précédent (24/11, terminé) : id 'prepa-cm-dec26', du 14/11 au 2/12, soirs 18h30 + samedis matin
  function creneauxSondage() {
    var out = [], d = dDe(SONDAGE.du), fin = dDe(SONDAGE.au);
    for (; d <= fin; d = ajout(d, 1)) {
      var k = cle(d), w = d.getDay();
      if (w === 0 || (SONDAGE.sauf || []).indexOf(k) >= 0) continue;
      if (w === 6 && !(SONDAGE.samedis || {})[k]) continue;
      out.push(k + 'T' + (w === 6 ? SONDAGE.samedis[k] : SONDAGE.soir));
    }
    return out;
  }
  // Raisons d'indisponibilité d'un créneau : dates fixées à la main + réunions publiques de quartier officielles de l'agenda
  function raisonsSondage(c) {
    var k = c.slice(0, 10), h = c.slice(11), r = [];
    if (SONDAGE.exclus[k]) r.push('🚫 ' + SONDAGE.exclus[k]);
    (D.evenements || []).forEach(function (e) {
      if (e.date !== k || e.type !== 'Réunion officielle') return;
      var eh = e.heure || '', soir = h >= '17:00';
      if (eh && (soir ? eh < '16:00' : eh >= '13:00')) return; // pas de chevauchement avec le créneau
      var q = e.quartier || e.lieu || '';
      var t = /^r[ée]union publique de quartier$/i.test((e.titre || '').trim()) ? 'Réunion publique de quartier' + (q ? ' : ' + q : '') : e.titre + (e.quartier ? ' (' + e.quartier + ')' : '');
      r.push('📣 ' + t + (eh ? ' · ' + hFmt(eh) : ''));
    });
    return r;
  }
  var SONDAGE_OUVERTS = {};
  var REP = { oui: ['✓ Oui', 'oui'], sib: ['Ça ne m\'arrange pas, mais je me libérerai', 'sib'], non: ['✗ Non', 'non'] };
  function voter(cr, rep, apres) {
    fetch('api.php', { method: 'POST', body: new URLSearchParams({ a: 'vote', s: SONDAGE.id, cr: cr, nom: moi, rep: rep }) })
      .then(function (r) { return r.json(); }).then(function (d) { if (d.sondages) D.sondages = d.sondages; apres(); })
      .catch(function () { alert('La réponse n\'a pas pu être enregistrée. Vérifiez la connexion.'); });
  }
  // Tableau de tous les résultats : une ligne par date, une colonne par personne, classement en un coup d'œil
  function ouvrirResultats(elus, R, crs) {
    var tri = 'score';
    var m = el('div', 'modale'), bx = el('div', 'modale-boite sond-res'); bx.setAttribute('role', 'dialog');
    bx.appendChild(el('h2', '', '📊 Résultats du sondage'));
    var bar = el('div', 'sond-res-tri');
    var b1 = el('button', 'on', '🏆 Les mieux placées'), b2 = el('button', '', '📅 Par date'); b1.type = b2.type = 'button';
    bar.appendChild(b1); bar.appendChild(b2); bx.appendChild(bar);
    var leg = el('p', 'sond-res-leg'); leg.innerHTML = '<i class="c-oui">✓</i> oui · <i class="c-sib">~</i> je me libérerai · <i class="c-non">✗</i> non · <i class="c-vide">·</i> pas répondu';
    bx.appendChild(leg);
    var zone = el('div', 'sond-res-zone'); bx.appendChild(zone);
    function lib(c) { var d = dDe(c.slice(0, 10)); return JC[d.getDay()] + ' ' + d.getDate() + ' ' + MC[d.getMonth()] + ' · ' + hFmt(c.slice(11)) + (d.getDay() === 6 && c.slice(11) < '12:00' ? ' (matin)' : ''); }
    function dessiner() {
      zone.textContent = '';
      var lignes = crs.map(function (c) {
        var r = R[c] || {}, o = 0, b = 0, n = 0;
        elus.forEach(function (e) { if (r[e] === 'oui') o++; else if (r[e] === 'sib') b++; else if (r[e] === 'non') n++; });
        return { c: c, r: r, o: o, b: b, n: n, ok: o + b, indispo: raisonsSondage(c).length > 0 };
      });
      if (tri === 'score') lignes.sort(function (x, y) { return (y.ok - x.ok) || (y.o - x.o) || (x.n - y.n) || x.c.localeCompare(y.c); });
      var max = Math.max.apply(null, lignes.map(function (x) { return x.ok; }).concat([0]));
      var t = el('table', 'sond-tab'), th = el('tr');
      th.appendChild(el('th', 'col-date', 'Date'));
      th.appendChild(el('th', 'col-jauge', 'Présents possibles'));
      elus.forEach(function (e) { var h = el('th', 'col-nom', initiales(e)); h.title = nomLong(e); th.appendChild(h); });
      var thead = el('thead'); thead.appendChild(th); t.appendChild(thead);
      var tb = el('tbody');
      lignes.forEach(function (x, rang) {
        var tr = el('tr', (x.indispo ? 'indispo ' : '') + (tri === 'score' && x.ok && x.ok === max ? 'top' : ''));
        var td = el('td', 'col-date'); td.appendChild(el('b', '', lib(x.c)));
        if (x.indispo) td.appendChild(el('span', 'mini-indispo', 'indisponible'));
        tr.appendChild(td);
        var j = el('td', 'col-jauge'), jb = el('div', 'jauge');
        [['o', x.o], ['b', x.b], ['n', x.n]].forEach(function (p) { if (p[1]) { var s2 = el('span', 'j-' + p[0]); s2.style.flex = p[1]; jb.appendChild(s2); } });
        var vide = elus.length - x.o - x.b - x.n; if (vide) { var sv = el('span', 'j-v'); sv.style.flex = vide; jb.appendChild(sv); }
        j.appendChild(jb); j.appendChild(el('span', 'j-txt', x.ok + ' / ' + elus.length)); tr.appendChild(j);
        elus.forEach(function (e) { var v = x.r[e] || ''; tr.appendChild(el('td', 'cel c-' + (v || 'vide'), v === 'oui' ? '✓' : v === 'sib' ? '~' : v === 'non' ? '✗' : '·')); });
        tb.appendChild(tr);
      });
      t.appendChild(tb); var wrap = el('div', 'sond-tab-wrap'); wrap.appendChild(t); zone.appendChild(wrap);
      if (tri === 'score' && max) {
        var tops = lignes.filter(function (x) { return x.ok === max; });
        zone.appendChild(el('p', 'sond-res-conclu', '👉 ' + (tops.length > 1 ? tops.length + ' dates à égalité' : 'Meilleure date') + ' : ' + tops.map(function (x) { return lib(x.c); }).join(', ') + ' (' + max + ' personnes possibles)'));
      }
    }
    function initiales(n) { return n.replace(/ \(collaborateur\)$/, '').split(/[ -]/).filter(function (w) { return w && !/^(de|Le|le)$/.test(w); }).map(function (w) { return w[0]; }).join('').toUpperCase().slice(0, 3); }
    b1.addEventListener('click', function () { tri = 'score'; b1.className = 'on'; b2.className = ''; dessiner(); });
    b2.addEventListener('click', function () { tri = 'date'; b2.className = 'on'; b1.className = ''; dessiner(); });
    var f = el('button', 'gest-fermer', 'Fermer'); f.type = 'button'; f.addEventListener('click', function () { m.remove(); }); bx.appendChild(f);
    m.addEventListener('click', function (e) { if (e.target === m) m.remove(); });
    m.appendChild(bx); document.body.appendChild(m); dessiner();
  }
  var SONDAGE_ACTIF = true; // 7/12 : sondage réunion com (janvier 2027) ; mettre false quand il est terminé
  function vueSondage(v) {
    if (!SONDAGE_ACTIF) {
      var z = el('section', 'bloc sond-vide');
      z.appendChild(el('h2', 'h2', '📊 Sondage'));
      z.appendChild(el('p', 'vide', 'Aucun sondage en cours pour le moment.'));
      v.appendChild(z); return;
    }
    var elus = (D.elus || []).slice(); // élu·es + Hugo (collaborateur) : tous les membres de l'appli votent
    var R = ((D.sondages || {})[SONDAGE.id]) || {}, crs = creneauxSondage();
    var tete = el('div', 'sond-tete'); tete.appendChild(el('h2', 'h2', '📊 ' + SONDAGE.titre)); tete.appendChild(el('p', 'sond-txt', SONDAGE.texte)); v.appendChild(tete);
    // Encart du haut : graphique en bâtons, un bâton par date (vert oui, jaune « je me libérerai », rouge non)
    (function () {
      var n = elus.length || 1, enc = el('section', 'sond-graph');
      enc.appendChild(el('h3', '', '📊 Résultats par jour'));
      var stats = crs.map(function (c) { var r = R[c] || {}, o = 0, b = 0, x = 0; elus.forEach(function (e) { if (r[e] === 'oui') o++; else if (r[e] === 'sib') b++; else if (r[e] === 'non') x++; }); return { c: c, o: o, b: b, n: x }; });
      var max = Math.max.apply(null, stats.map(function (t) { return t.o + t.b; }).concat([0]));
      var g = el('div', 'sg-zone');
      stats.forEach(function (t) {
        var col = el('div', 'sg-col' + (max && t.o + t.b === max ? ' top' : ''));
        col.title = t.o + ' oui · ' + t.b + ' je me libérerai · ' + t.n + ' non';
        col.appendChild(el('span', 'sg-nb', (t.o + t.b) ? String(t.o + t.b) : ''));
        var bat = el('div', 'sg-bat');
        [['n', t.n], ['b', t.b], ['o', t.o]].forEach(function (p) { if (p[1]) { var s2 = el('span', 'j-' + p[0]); s2.style.height = (p[1] / n * 100) + '%'; bat.appendChild(s2); } });
        col.appendChild(bat);
        var d = dDe(t.c.slice(0, 10)), lj = el('span', 'sg-j'); lj.appendChild(el('span', '', JC[d.getDay()].replace('.', ''))); lj.appendChild(el('b', '', String(d.getDate()))); col.appendChild(lj);
        g.appendChild(col);
      });
      enc.appendChild(g);
      var leg = el('p', 'sond-res-leg'); leg.innerHTML = '<i class="c-oui">✓</i> oui · <i class="c-sib">~</i> je me libérerai · <i class="c-non">✗</i> non · chiffre = présents possibles sur ' + elus.length;
      enc.appendChild(leg);
      if (max) { var tops = stats.filter(function (t) { return t.o + t.b === max; }); enc.appendChild(el('p', 'sg-conclu', '👉 ' + (tops.length > 1 ? 'À égalité : ' : 'En tête : ') + tops.map(function (t) { var d = dDe(t.c.slice(0, 10)); return JOURS[d.getDay()] + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()]; }).join(', ') + ' (' + max + ' présents possibles)')); }
      else enc.appendChild(el('p', 'sg-conclu', 'Pas encore de réponse.'));
      v.appendChild(enc);
    })();
    // Qui a répondu
    var repondu = elus.filter(function (n) { return crs.some(function (c) { return (R[c] || {})[n]; }); });
    var manque = elus.filter(function (n) { return repondu.indexOf(n) < 0; });
    var st = el('div', 'sond-stat');
    st.appendChild(el('b', '', repondu.length + ' / ' + elus.length + ' personnes ont répondu'));
    if (manque.length) st.appendChild(el('span', '', ' · en attente : ' + manque.map(COURT).join(', ')));
    v.appendChild(st);
    var bRes = el('button', 'sond-res-bt', '📊 Voir tous les résultats'); bRes.type = 'button';
    bRes.addEventListener('click', function () { ouvrirResultats(elus, R, crs); }); v.appendChild(bRes);
    // Meilleure date
    function score(c) { var r = R[c] || {}, o = 0, b = 0, n = 0; elus.forEach(function (e) { if (r[e] === 'oui') o++; else if (r[e] === 'sib') b++; else if (r[e] === 'non') n++; }); return { o: o, b: b, n: n, s: o * 2 + b - n * 3 }; }
    var best = null; [false, true].forEach(function (grise) { if (best) return; crs.forEach(function (c) { if (!!raisonsSondage(c).length !== grise) return; var x = score(c); if ((x.o + x.b) && (!best || x.o + x.b > best.x.o + best.x.b || (x.o + x.b === best.x.o + best.x.b && x.o > best.x.o))) best = { c: c, x: x, grise: grise }; }); });
    function lib(c) { var d = dDe(c.slice(0, 10)); return JOURS[d.getDay()] + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()] + ' · ' + hFmt(c.slice(11)) + (d.getDay() === 6 && c.slice(11) < '12:00' ? ' (matin)' : ''); }
    if (best) { var bb = el('div', 'sond-best'); bb.appendChild(el('span', '', '🏆 Meilleure date pour l\'instant')); bb.appendChild(el('b', '', lib(best.c))); if (best.grise) bb.appendChild(el('span', 'sond-imp', 'date en principe indisponible')); bb.appendChild(el('span', '', best.x.o + ' oui · ' + best.x.b + ' « je me libérerai » · ' + best.x.n + ' non')); v.appendChild(bb); }
    var peutRep = moi && elus.indexOf(moi) >= 0;
    if (!peutRep) v.appendChild(el('p', 'sond-aide', moi ? '👉 Choisissez le nom d\'un·e élu·e dans le rond en haut à droite pour répondre à sa place.' : '👉 Choisissez votre nom dans le rond en haut à droite pour répondre.'));
    else v.appendChild(el('p', 'sond-aide', 'Vous répondez pour : ' + nomLong(moi)));
    var liste = el('div', 'sond-liste');
    crs.forEach(function (c) {
      var raisons = raisonsSondage(c);
      var r = R[c] || {}, x = score(c), carte = el('div', 'sond-cr' + (raisons.length ? ' exclu' : '') + (best && best.c === c ? ' best' : '') + (c.slice(0, 10) <= AUJ ? ' passe' : ''));
      var h = el('div', 'sond-cr-h'); h.appendChild(el('b', '', lib(c)));
      if (raisons.length) h.appendChild(el('span', 'sond-imp', 'Indisponible'));
      var jauge = el('span', 'sond-jauge'); jauge.appendChild(el('i', 'o', x.o ? '✓ ' + x.o : '')); jauge.appendChild(el('i', 'b', x.b ? '~ ' + x.b : '')); jauge.appendChild(el('i', 'n', x.n ? '✗ ' + x.n : '')); h.appendChild(jauge);
      carte.appendChild(h);
      raisons.forEach(function (t) { carte.appendChild(el('p', 'sond-raison', t)); });
      // Date grisée : on peut quand même la remplir, en cas d'urgence
      if (peutRep && raisons.length && !x.o && !x.b && !x.n && !SONDAGE_OUVERTS[c]) {
        var rq = el('button', 'sond-quandmeme', '✍️ Remplir quand même'); rq.type = 'button';
        rq.addEventListener('click', function () { SONDAGE_OUVERTS[c] = true; var y = window.scrollY; rendre(); window.scrollTo(0, y); });
        carte.appendChild(rq);
      } else if (peutRep) {
        var bt = el('div', 'sond-bt');
        Object.keys(REP).forEach(function (k) {
          var b = el('button', 'sond-' + k + (r[moi] === k ? ' on' : ''), REP[k][0]); b.type = 'button';
          b.addEventListener('click', function () { voter(c, r[moi] === k ? '' : k, function () { var y = window.scrollY; rendre(); window.scrollTo(0, y); }); });
          bt.appendChild(b);
        });
        carte.appendChild(bt);
      }
      var noms = el('div', 'sond-noms');
      [['oui', '✓ '], ['sib', '~ '], ['non', '✗ ']].forEach(function (t) {
        var n = elus.filter(function (e) { return r[e] === t[0]; }).map(COURT); if (n.length) noms.appendChild(el('span', 'n-' + t[0], t[1] + n.join(', ')));
      });
      if (noms.children.length) carte.appendChild(noms);
      liste.appendChild(carte);
    });
    v.appendChild(liste);
  }
  function rendre() {
    var v = document.getElementById('vue'); v.textContent = '';
    document.querySelectorAll('.onglets button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-v') === vue); });
    document.body.classList.toggle('vue-agenda', vue === 'agenda'); if (window.majBarreBas) window.majBarreBas();
    ({ jour: vueJour, agenda: vueAgenda, quartiers: vueQuartiers, archives: vueArchives, sondage: vueSondage, recherche: vueRecherche }[vue] || vueJour)(v);
    var p = el('p', 'pied', 'Données mises à jour ' + (D.maj ? 'le ' + new Date(D.maj).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '')); v.appendChild(p);
  }
  document.querySelectorAll('.onglets button').forEach(function (b) {
    b.addEventListener('click', function () { vue = b.getAttribute('data-v'); if (vue === 'agenda') formatAg = 'liste'; store('vm-vue', vue); rendre(); window.scrollTo(0, 0); });
  });

  // Après « tirer pour actualiser », on relit la feuille sans attendre le cache du serveur
  var fraisDemande = false; try { fraisDemande = sessionStorage.getItem('vm-frais') === '1'; sessionStorage.removeItem('vm-frais'); } catch (e) {}
  charger(fraisDemande);

  // ---------- Tirer vers le bas pour actualiser (téléphone, application installée comprise) ----------
  (function () {
    if (!('ontouchstart' in window)) return;
    var ind = el('div', 'ptr'), rond = el('span', 'ptr-rond', '↻'), txt = el('span', 'ptr-txt', 'Tirer pour actualiser');
    ind.appendChild(rond); ind.appendChild(txt); document.body.appendChild(ind);
    var y0 = null, dy = 0, SEUIL = 75, enCours = false;
    function modaleOuverte() { return [].some.call(document.querySelectorAll('.modale'), function (m) { return !m.hidden && m.offsetParent !== null; }); }
    document.addEventListener('touchstart', function (e) {
      if (enCours || window.scrollY > 0 || e.touches.length !== 1 || modaleOuverte()) { y0 = null; return; }
      y0 = e.touches[0].clientY; dy = 0;
    }, { passive: true });
    document.addEventListener('touchmove', function (e) {
      if (y0 === null) return;
      dy = e.touches[0].clientY - y0;
      if (dy <= 0 || window.scrollY > 0) { ind.style.transform = ''; ind.classList.remove('vis'); return; }
      var d = Math.min(dy * 0.55, 110);
      ind.classList.add('vis'); ind.style.transform = 'translate(-50%,' + d + 'px)';
      rond.style.transform = 'rotate(' + (dy * 2) + 'deg)';
      var pret = dy * 0.55 >= SEUIL; ind.classList.toggle('pret', pret); txt.textContent = pret ? 'Relâcher pour actualiser' : 'Tirer pour actualiser';
    }, { passive: true });
    document.addEventListener('touchend', function () {
      if (y0 === null) return; y0 = null;
      if (dy * 0.55 >= SEUIL) {
        enCours = true; ind.classList.add('charge'); txt.textContent = 'Actualisation…';
        ind.style.transform = 'translate(-50%,70px)';
        try { sessionStorage.setItem('vm-frais', '1'); } catch (e) {}
        setTimeout(function () { location.reload(); }, 150);
      } else { ind.style.transform = ''; ind.classList.remove('vis', 'pret'); }
    });
  })();
  setInterval(rafraichirPresences, 20000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { AUJ = cle(new Date()); rafraichirPresences(); } });

  // ---------- Partager une actualité sur WhatsApp, Telegram, Signal, SMS, mail (pour tout le monde) ----------
  var ICO_TG = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2.2 7.4 13.4 2.6c.5-.2 1 .3.8.8L9.4 14c-.2.5-.9.5-1.1 0L6.6 10 2.4 8.4c-.5-.2-.5-.8-.2-1Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M6.6 10 10.4 5.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
  function texteActu(x) {
    return ['📰 ' + x.titre, (x.texte || '').trim(), x.lien ? x.lien : '', x.source ? '(' + x.source + ')' : '', '— partagé depuis l\'appli Vivre Mieux'].filter(Boolean).join('\n');
  }
  function btPartageActu(x) {
    var b = el('button', 'bt-copie bt-partage-actu'); b.type = 'button'; b.title = 'Partager (WhatsApp, Telegram, Signal, SMS, mail…)'; b.setAttribute('aria-label', 'Partager cette actualité');
    b.innerHTML = ICO_TG;
    b.addEventListener('click', function (ev) { ev.stopPropagation(); ouvrirPartageActu(x); });
    return b;
  }
  // Ronds d'applis (WhatsApp, Telegram, SMS, Mail, Signal, Autres, Copier) : réutilisés partout
  function grilleApps(getTexte, getSujet, lienPrincipal, apres) {
    var u = encodeURIComponent, g = el('div', 'pa-grille'), msg = el('p', 'nb pa-msg');
    function t() { return getTexte(); }
    function copier() {
      var tx = t();
      (navigator.clipboard ? navigator.clipboard.writeText(tx) : Promise.reject()).then(function () { msg.textContent = '✓ Copié : collez-le dans la conversation.'; })
        .catch(function () { var ta = el('textarea'); ta.value = tx; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); msg.textContent = '✓ Copié.'; } catch (y) {} ta.remove(); });
    }
    function rond(nom, coul, ic) { var r = el('span', 'pa-rond', ic); r.style.background = coul; return r; }
    function lienApp(nom, coul, ic, fHref) {
      var l = el('a', 'pa-app'); l.target = '_blank'; l.rel = 'noopener'; l.href = '#';
      l.appendChild(rond(nom, coul, ic)); l.appendChild(el('span', 'pa-nom', nom));
      l.addEventListener('click', function () { l.href = fHref(); if (apres) setTimeout(apres, 300); }); g.appendChild(l);
    }
    function btApp(nom, coul, ic, f) { var b = el('button', 'pa-app'); b.type = 'button'; b.appendChild(rond(nom, coul, ic)); b.appendChild(el('span', 'pa-nom', nom)); b.addEventListener('click', f); g.appendChild(b); }
    lienApp('WhatsApp', '#25D366', 'W', function () { return 'https://wa.me/?text=' + u(t()); });
    lienApp('Telegram', '#229ED9', 'T', function () { var l = lienPrincipal ? lienPrincipal() : ''; var tx = t(); return 'https://t.me/share/url?url=' + u(l || ' ') + '&text=' + u(l ? tx.replace(l + '\n', '') : tx); });
    lienApp('SMS', '#34C759', '💬', function () { return 'sms:?&body=' + u(t()); });
    lienApp('Mail', '#5B6B73', '✉', function () { return 'mailto:?subject=' + u(getSujet()) + '&body=' + u(t()); });
    btApp('Signal', '#3A76F0', 'S', function () {
      if (navigator.share) navigator.share({ title: getSujet(), text: t() }).catch(function () {});
      else { copier(); msg.textContent = '✓ Copié : ouvrez Signal et collez le message dans la conversation.'; }
    });
    if (navigator.share) btApp('Autres', '#0e6b41', '⋯', function () { navigator.share({ title: getSujet(), text: t() }).catch(function () {}); });
    btApp('Copier', '#123326', '⧉', copier);
    var z = el('div', 'pa-zone'); z.appendChild(g); z.appendChild(msg); return z;
  }
  function ouvrirPartageTexte(titre, sousTitre, texte, lienP) {
    var m = el('div', 'modale'), bx = el('div', 'modale-boite gestion partage-actu'); bx.setAttribute('role', 'dialog');
    bx.appendChild(el('h2', '', 'Partager'));
    var ap = el('div', 'er-apercu'); ap.appendChild(el('b', '', titre)); if (sousTitre) ap.appendChild(el('p', '', sousTitre)); bx.appendChild(ap);
    bx.appendChild(grilleApps(function () { return texte; }, function () { return titre; }, function () { return lienP || ''; }, function () { m.remove(); }));
    var f = el('button', 'gest-fermer', 'Fermer'); f.type = 'button'; f.addEventListener('click', function () { m.remove(); }); bx.appendChild(f);
    m.addEventListener('click', function (e) { if (e.target === m) m.remove(); });
    m.appendChild(bx); document.body.appendChild(m);
  }
  function ouvrirPartageActu(x) { ouvrirPartageTexte(x.titre, x.source || '', texteActu(x), x.lien || ''); }
  function btPartageEv(e) {
    var b = el('button', 'bt-copie bt-partage-actu bt-partage-ev'); b.type = 'button'; b.title = 'Partager (WhatsApp, Telegram, Signal, SMS, mail…)'; b.setAttribute('aria-label', 'Partager ce rendez-vous');
    b.innerHTML = ICO_TG;
    b.addEventListener('click', function (ev) {
      ev.stopPropagation(); var d = dDe(e.date);
      ouvrirPartageTexte(e.titre, JOURS[d.getDay()] + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()] + (e.heure ? ' à ' + e.heure.replace(':', 'h') : '') + (lieuDe(e) ? ' · ' + lieuDe(e) : ''),
        '📅 ' + texteEv(e, true) + '\n— partagé depuis l\'appli Vivre Mieux', e.lien || '');
    });
    return b;
  }

  // ---------- Flèche d'envoi sur chaque événement, actu et info de quartier (pour Hugo) ----------
  var ICO_ENVOI = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M3.4 11.1 19.6 4.3c.8-.3 1.6.4 1.3 1.2l-5.6 15.1c-.3.8-1.4.9-1.8.1l-2.7-5.2-5.3-2.6c-.8-.4-.7-1.5.1-1.8Z" fill="currentColor"/><path d="m10.8 15.4 5.6-7.6" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg>';
  // même style que les boutons copier et agenda (trait fin)
  var ICO_ENVOI_FIN = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 6.6a4 4 0 0 1 8 0c0 4.2 1.7 5.6 1.7 5.6H2.3S4 10.8 4 6.6Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M6.6 14a1.5 1.5 0 0 0 2.8 0" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>'; // cloche : envoyer en notification
  function btNotif(contenu) {
    var b = el('button', 'bt-copie bt-notif'); b.type = 'button'; b.title = 'Envoyer en notification à un·e élu·e (cloche)'; b.setAttribute('aria-label', b.title);
    b.innerHTML = ICO_ENVOI_FIN;
    b.addEventListener('click', function (ev) { ev.stopPropagation(); ouvrirEnvoiRapide(contenu()); });
    return b;
  }
  function notifDeEv(e) {
    var d = dDe(e.date);
    return { titre: '📅 ' + e.titre, ev: e.id, lien: '',
      texte: JOURS[d.getDay()] + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()] + (e.heure ? ' à ' + e.heure.replace(':', 'h') : '') + (lieuDe(e) ? ' · ' + lieuDe(e) : '') };
  }
  function notifDeTexte(x, ic) {
    var t = (x.texte || '').replace(/\s+/g, ' ').trim();
    return { titre: ic + x.titre, ev: '', lien: /^https?:\/\//.test(x.lien || '') ? x.lien : '',
      texte: (x.quartier ? x.quartier + ' · ' : '') + (t.length > 220 ? t.slice(0, 217) + '…' : t) };
  }
  // Petite fenêtre : je touche les noms, puis « Envoyer »
  function ouvrirEnvoiRapide(n) {
    var m = el('div', 'modale'), bx = el('div', 'modale-boite gestion envoi-rapide'); bx.setAttribute('role', 'dialog');
    bx.appendChild(el('h2', '', 'Envoyer à…'));
    var ap = el('div', 'er-apercu'); ap.appendChild(el('b', '', n.titre)); if (n.texte) ap.appendChild(el('p', '', n.texte)); bx.appendChild(ap);
    var choisis = {}, liste = el('div', 'er-noms');
    function puce(nom, txt) {
      var b = el('button', 'er-nom', txt); b.type = 'button';
      var k = (D.abonnes || {})[nom]; if (nom !== 'tous' && !k) { b.classList.add('sans'); b.title = 'Notifications pas encore activées : le message restera visible sous sa cloche'; }
      b.addEventListener('click', function () {
        if (nom === 'tous') { var on = !choisis.tous; choisis = {}; if (on) choisis.tous = true; }
        else { delete choisis.tous; if (choisis[nom]) delete choisis[nom]; else choisis[nom] = true; }
        [].forEach.call(liste.children, function (x) { x.classList.toggle('on', !!choisis[x.getAttribute('data-n')]); });
        bt.disabled = !Object.keys(choisis).length;
      });
      b.setAttribute('data-n', nom); liste.appendChild(b);
    }
    puce('tous', '👥 Tout le groupe');
    (D.elus || []).forEach(function (nom) { puce(nom, nom.replace(' (collaborateur)', ' (moi)')); });
    bx.appendChild(liste);
    bx.appendChild(el('p', 'nb', 'Les noms en gris n\'ont pas encore activé les notifications : ils verront le message sous leur cloche.'));
    var fC = null;
    if (!store('vm-code-envoi')) { fC = el('input', 'nt-champ'); fC.type = 'password'; fC.placeholder = 'Code d\'envoi (demandé une seule fois)'; bx.appendChild(fC); }
    var bt = el('button', 'bt-valider er-envoyer'); bt.type = 'button'; bt.disabled = true; bt.innerHTML = ICO_ENVOI + ' <span>Envoyer</span>';
    var msg = el('p', 'nb'); bx.appendChild(bt); bx.appendChild(msg);
    bt.addEventListener('click', function () {
      var code = fC ? fC.value : store('vm-code-envoi');
      bt.disabled = true; msg.textContent = 'Envoi…';
      postJson('push_envoi', { code: code, a: Object.keys(choisis), titre: n.titre.slice(0, 80), texte: n.texte.slice(0, 300), ev: n.ev || '', lien: n.lien || '' }).then(function (d) {
        if (d.erreur === 'code_envoi') {
          try { localStorage.removeItem('vm-code-envoi'); } catch (x) {}
          msg.textContent = 'Code d\'envoi incorrect.'; bt.disabled = false;
          if (!fC) { fC = el('input', 'nt-champ'); fC.type = 'password'; fC.placeholder = 'Code d\'envoi'; bx.insertBefore(fC, bt); }
          fC.focus(); return;
        }
        if (!d.ok) { msg.textContent = 'L\'envoi a échoué.'; bt.disabled = false; return; }
        if (fC) store('vm-code-envoi', fC.value);
        var k = Object.keys(d.recus || {}).reduce(function (s, x) { return s + d.recus[x]; }, 0);
        msg.textContent = '✅ Envoyé (' + k + ' appareil' + (k > 1 ? 's' : '') + ').';
        rafraichirPresences(); setTimeout(function () { m.remove(); }, 1200);
      }).catch(function () { bt.disabled = false; msg.textContent = 'Pas de connexion.'; });
    });
    var f = el('button', 'gest-fermer', 'Fermer'); f.type = 'button'; f.addEventListener('click', function () { m.remove(); }); bx.appendChild(f);
    m.addEventListener('click', function (e) { if (e.target === m) m.remove(); });
    m.appendChild(bx); document.body.appendChild(m);
  }

  // ---------- Notifications (cloche) : activer sur cet appareil, mes messages, envoi par Hugo ----------
  var PUSH_OK = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  var IOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var INSTALLEE = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  function nomNotif() { return store('vm-push-nom') || moi; }
  // Lu / effacé : gardé sur le serveur pour chaque personne (même état sur son téléphone et son ordinateur)
  function etatNotif() { var e = (D.notif_etat || {})[nomNotif()] || {}; return { vu: e.vu || '', effaces: e.effaces || [] }; }
  function horodatage(iso) { var t = Date.parse(iso || ''); return isNaN(t) ? 0 : t; }
  function mesNotifs() {
    var n = nomNotif(), eff = etatNotif().effaces;
    return (D.notifs || []).filter(function (x) { return ((x.a || []).indexOf('tous') >= 0 || (n && (x.a || []).indexOf(n) >= 0)) && eff.indexOf(x.id) < 0; });
  }
  function estNouvelle(x) { return horodatage(x.le) > Math.max(horodatage(etatNotif().vu), horodatage(store('vm-notif-vu'))); }
  function nonLues() { return mesNotifs().filter(estNouvelle).length; }
  function majCloche() {
    var b = document.getElementById('cloche'), nb = document.getElementById('cloche-nb'); if (!b) return;
    var k = nonLues(); nb.textContent = k > 9 ? '9+' : String(k); nb.hidden = !k;
    b.classList.toggle('a-des-notifs', k > 0); b.setAttribute('aria-label', k ? k + ' notification' + (k > 1 ? 's' : '') + ' non lue' + (k > 1 ? 's' : '') : 'Notifications');
    // pastille sur l'icône de l'appli (écran d'accueil, barre des tâches) quand le système le permet
    try { if (navigator.setAppBadge) { if (k) navigator.setAppBadge(k); else navigator.clearAppBadge(); } } catch (e) {}
    try { caches.open('vm-badge').then(function (c) { c.put('compte', new Response(String(k))); }); } catch (e) {}    if (document.getElementById('bulle-notif')) majBulleInvitation(true);
  }
  function envoyerEtat(corps) {
    var n = nomNotif(); if (!n) return Promise.resolve();
    corps.nom = n;
    return postJson('notif_etat', corps).then(function (d) { if (d && d.notif_etat) { D.notif_etat = d.notif_etat; majCloche(); } }).catch(function () {});
  }
  function effacerLocalement(ids) {
    var n = nomNotif(); if (!n) return;
    D.notif_etat = D.notif_etat && !Array.isArray(D.notif_etat) ? D.notif_etat : {};
    var e = D.notif_etat[n] = D.notif_etat[n] || { vu: '', effaces: [] }; e.effaces = (e.effaces || []).concat(ids);
    majCloche();
  }
  function appareil() {
    var u = navigator.userAgent, o = /iphone/i.test(u) ? 'iPhone' : /ipad/i.test(u) ? 'iPad' : /android/i.test(u) ? 'Android' : /windows/i.test(u) ? 'PC Windows' : /mac/i.test(u) ? 'Mac' : 'Ordinateur';
    var n = /edg\//i.test(u) ? 'Edge' : /firefox|fxios/i.test(u) ? 'Firefox' : /chrome|crios/i.test(u) ? 'Chrome' : /safari/i.test(u) ? 'Safari' : '';
    return o + (n ? ' · ' + n : '') + (INSTALLEE ? ' (appli)' : '');
  }
  function octetsDe(b64) { var s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4)); var a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
  function abonnementActuel() {
    if (!PUSH_OK) return Promise.resolve(null);
    return navigator.serviceWorker.ready.then(function (r) { return r.pushManager.getSubscription(); }).catch(function () { return null; });
  }
  function postJson(a, corps) {
    return fetch('api.php?a=' + a, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) }).then(function (r) { return r.json(); });
  }
  function activerNotifs(nom) {
    return Notification.requestPermission().then(function (perm) {
      if (perm !== 'granted') throw new Error('refus');
      return Promise.all([navigator.serviceWorker.ready, fetch('api.php?a=push_cle', { cache: 'no-store' }).then(function (r) { return r.json(); })]);
    }).then(function (x) {
      var reg = x[0], cle = x[1].cle; if (!cle) throw new Error('serveur');
      return reg.pushManager.getSubscription().then(function (s) { return s || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: octetsDe(cle) }); });
    }).then(function (s) {
      var j = s.toJSON();
      return postJson('push_abo', { nom: nom, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, appareil: appareil() }).then(function (d) {
        if (!d.ok) throw new Error('serveur'); store('vm-push-nom', nom); D.abonnes = D.abonnes || {}; D.abonnes[nom] = (D.abonnes[nom] || 0) + 1; return s;
      });
    });
  }
  function dateNotif(iso) { var d = new Date(iso); return d.getDate() + ' ' + MOIS[d.getMonth()] + ' à ' + ('0' + d.getHours()).slice(-2) + 'h' + ('0' + d.getMinutes()).slice(-2); }
  function allerEvenement(id) {
    var e = D.evenements.filter(function (x) { return x.id === id; })[0]; if (!e) return false;
    vue = 'agenda'; store('vm-vue', vue); monAgenda = false; presElus = false; filtre = 'tout'; jourChoisi = e.date; rendre(); window.scrollTo(0, 0); return true;
  }

  var rafraichirListe = null;
  function ilYa(iso) {
    var t = horodatage(iso), s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 60) return 'à l\'instant'; if (s < 3600) return 'il y a ' + Math.floor(s / 60) + ' min';
    if (s < 86400) return 'il y a ' + Math.floor(s / 3600) + ' h';
    if (s < 2 * 86400) return 'hier à ' + dateNotif(iso).split(' à ')[1];
    return dateNotif(iso);
  }
  var popNotifs = null;
  function estHugo() { return /collaborateur/.test(moi || '') || /collaborateur/.test(store('vm-push-nom') || ''); }
  // Fenêtre qui s'ouvre juste sous la cloche (comme sur un réseau social)
  function ouvrirNotifs() {
    if (popNotifs) { popNotifs.fermer(); return; }
    var cl = document.getElementById('cloche');
    var bx = el('div', 'nt-pop'); bx.setAttribute('role', 'dialog'); bx.setAttribute('aria-label', 'Notifications');
    var fl = el('span', 'nt-fleche'); bx.appendChild(fl);
    var haut = el('div', 'nt-haut'); bx.appendChild(haut);
    var retour = el('button', 'nt-icone', '←'); retour.type = 'button'; retour.setAttribute('aria-label', 'Retour aux notifications'); retour.title = 'Retour';
    var titre = el('span', 'nt-titre', 'Notifications');
    var outils = el('span', 'nt-outils');
    var bEnv = el('button', 'nt-icone nt-envoyer'); bEnv.type = 'button';
    bEnv.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M3.4 11.1 19.6 4.3c.8-.3 1.6.4 1.3 1.2l-5.6 15.1c-.3.8-1.4.9-1.8.1l-2.7-5.2-5.3-2.6c-.8-.4-.7-1.5.1-1.8Z" fill="currentColor"/><path d="m10.8 15.4 5.6-7.6" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg>'; bEnv.setAttribute('aria-label', 'Envoyer une notification'); bEnv.title = 'Envoyer une notification';
    var bReg = el('button', 'nt-icone', '⚙️'); bReg.type = 'button'; bReg.setAttribute('aria-label', 'Réglages des notifications'); bReg.title = 'Réglages';
    outils.appendChild(bEnv); outils.appendChild(bReg);
    haut.appendChild(retour); haut.appendChild(titre); haut.appendChild(outils);
    var zone = el('div', 'nt-zone'); bx.appendChild(zone);
    function placer() {
      var r = cl.getBoundingClientRect(), l = Math.min(380, window.innerWidth - 16);
      var gauche = Math.max(8, Math.min(r.right + 12 - l, window.innerWidth - l - 8));
      bx.style.width = l + 'px'; bx.style.left = gauche + 'px';
      if (r.top > window.innerHeight / 2) { // cloche dans la barre du bas (téléphone) : la fenêtre s'ouvre au-dessus
        bx.style.top = 'auto'; bx.style.bottom = (window.innerHeight - r.top + 12) + 'px'; bx.style.maxHeight = (r.top - 24) + 'px'; bx.classList.add('vers-haut');
      } else { bx.style.bottom = 'auto'; bx.style.top = (r.bottom + 10) + 'px'; bx.style.maxHeight = (window.innerHeight - r.bottom - 20) + 'px'; bx.classList.remove('vers-haut'); }
      fl.style.left = (r.left + r.width / 2 - gauche - 7) + 'px';
    }
    function horsClic(e) { if (!bx.contains(e.target) && !cl.contains(e.target)) fermer(); }
    function echap(e) { if (e.key === 'Escape') fermer(); }
    function fermer() {
      bx.remove(); rafraichirListe = null; popNotifs = null; cl.classList.remove('ouverte');
      document.removeEventListener('mousedown', horsClic, true); document.removeEventListener('touchstart', horsClic, true);
      document.removeEventListener('keydown', echap); window.removeEventListener('resize', placer); window.removeEventListener('scroll', placer);
    }
    var mode = 'liste';
    function montrer(md) {
      mode = md; if (md === 'liste') peindreListe(); mm.hidden = md !== 'liste'; ap.hidden = md !== 'reglage'; en.hidden = md !== 'envoi';
      retour.hidden = md === 'liste'; outils.hidden = md !== 'liste';
      titre.textContent = md === 'reglage' ? 'Réglages' : md === 'envoi' ? 'Envoyer' : 'Notifications';
      bEnv.hidden = !estHugo(); zone.scrollTop = 0;
    }
    retour.addEventListener('click', function () { montrer('liste'); });
    bReg.addEventListener('click', function () { montrer('reglage'); });
    bEnv.addEventListener('click', function () { montrer('envoi'); });

    // 1) La liste des messages (comme sur un réseau social)
    var mm = el('div', 'nt-liste'); zone.appendChild(mm);
    var vuAvant = Math.max(horodatage(etatNotif().vu), horodatage(store('vm-notif-vu'))); // les « nouveaux » restent en couleur pendant cette ouverture
    function peindreListe() {
      mm.textContent = '';
      var liste = mesNotifs();
      var tete = el('div', 'nt-tete');
      tete.appendChild(el('span', 'nt-pour', nomNotif() ? 'Pour ' + nomNotif().replace(' (collaborateur)', '') : 'Choisissez votre prénom dans le rond en haut à droite'));
      if (liste.length > 1) {
        var tout = el('button', 'nt-tout', 'Tout effacer'); tout.type = 'button';
        tout.addEventListener('click', function () {
          if (!confirm('Effacer toutes les notifications de la liste ?')) return;
          var ids = liste.map(function (x) { return x.id; }); effacerLocalement(ids); peindreListe(); envoyerEtat({ effacer: ids });
        });
        tete.appendChild(tout);
      }
      mm.appendChild(tete);
      if (!liste.length) { mm.appendChild(el('p', 'nt-vide', '🔔 Aucune notification pour le moment.')); return; }
      if (liste.length) mm.appendChild(el('p', 'nt-astuce', 'Glissez une notification vers la gauche ou touchez ✕ pour l\'effacer.'));
      liste.slice(0, 40).forEach(function (x) {
        var ligne = el('div', 'nt-ligne'), fondR = el('div', 'nt-fond', 'Effacer');
        var c = el('div', 'nt-msg' + (horodatage(x.le) > vuAvant ? ' nouveau' : '') + (x.ev || x.lien || x.chat ? ' cliquable' : ''));
        var ic = el('span', 'nt-ic', x.chat ? '💬' : x.ev ? '📅' : x.lien ? '📰' : '🔔'); c.appendChild(ic);
        var corps = el('div', 'nt-corps');
        corps.appendChild(el('b', '', x.titre)); if (x.texte) corps.appendChild(el('p', '', x.texte));
        corps.appendChild(el('span', 'nt-date', ilYa(x.le) + ((x.a || [])[0] === 'tous' ? ' · à tout le groupe' : '') + (x.chat ? ' · répondre →' : x.ev ? ' · voir dans l\'agenda →' : x.lien ? ' · lire →' : '')));
        c.appendChild(corps);
        var croix = el('button', 'nt-x', '✕'); croix.type = 'button'; croix.setAttribute('aria-label', 'Effacer cette notification'); croix.title = 'Effacer';
        c.appendChild(croix);
        function effacer() {
          ligne.classList.add('part'); effacerLocalement([x.id]); envoyerEtat({ effacer: [x.id] });
          setTimeout(peindreListe, 250);
        }
        croix.addEventListener('click', function (e) { e.stopPropagation(); effacer(); });
        c.addEventListener('click', function () { if (glisse) return; if (x.chat) { fermer(); ouvrirChat(x.chat); return; } if (x.ev) { fermer(); allerEvenement(x.ev); } else if (/^https?:\/\//.test(x.lien || '')) { window.open(x.lien, '_blank', 'noopener'); } });
        // glisser vers la gauche pour effacer
        var x0 = null, y0 = 0, dx = 0, glisse = false;
        c.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; glisse = false; c.style.transition = 'none'; }, { passive: true });
        c.addEventListener('touchmove', function (e) {
          if (x0 === null) return;
          var mx = e.touches[0].clientX - x0, my = e.touches[0].clientY - y0;
          if (!glisse && Math.abs(my) > Math.abs(mx)) { x0 = null; return; } // on fait défiler la liste
          if (Math.abs(mx) > 8) glisse = true;
          dx = Math.min(0, mx); c.style.transform = 'translateX(' + dx + 'px)';
        }, { passive: true });
        c.addEventListener('touchend', function () {
          if (x0 === null) return; x0 = null; c.style.transition = '';
          if (dx < -90) { c.style.transform = 'translateX(-110%)'; effacer(); } else { c.style.transform = ''; }
          setTimeout(function () { glisse = false; }, 50);
        });
        ligne.appendChild(fondR); ligne.appendChild(c); mm.appendChild(ligne);
      });
      // ouvrir la liste = tout est lu (sur tous les appareils de la personne)
      var dernier = liste[0].le;
      if (horodatage(dernier) > horodatage(etatNotif().vu)) { store('vm-notif-vu', dernier); envoyerEtat({ vu: dernier }); }
      majCloche();
    }
    peindreListe(); rafraichirListe = peindreListe;

    // 2) Cet appareil
    var ap = el('div', 'nt-reglage'); zone.appendChild(ap);
    function peindreAppareil() {
      ap.textContent = '';
      ap.appendChild(el('h3', '', 'Sur cet appareil'));
      if (IOS && !INSTALLEE) {
        ap.appendChild(el('p', '', 'Sur iPhone, les notifications ne marchent que dans l\'appli installée : touchez Partager ⎙ puis « Sur l\'écran d\'accueil », ouvrez Vivre Mieux depuis l\'écran d\'accueil et revenez ici sur la cloche 🔔.'));
        return;
      }
      if (!PUSH_OK) { ap.appendChild(el('p', '', 'Ce navigateur ne sait pas recevoir de notifications. Essayez avec Chrome, Edge, Firefox ou Safari à jour.')); return; }
      if (Notification.permission === 'denied') {
        ap.appendChild(el('p', '', 'Les notifications sont bloquées pour ce site. Autorisez-les dans les réglages du navigateur (ou du téléphone, rubrique Notifications), puis revenez ici.'));
        return;
      }
      abonnementActuel().then(function (s) {
        var nom = store('vm-push-nom');
        if (s && nom) {
          ap.appendChild(el('p', 'nt-ok', '✅ Activées pour ' + nom.replace(' (collaborateur)', '') + ' sur cet appareil.'));
          var ess = el('button', 'pb', 'Recevoir un essai'); ess.type = 'button';
          var dsc = el('button', 'pb peut', 'Désactiver'); dsc.type = 'button';
          var msg = el('p', 'nb');
          ess.addEventListener('click', function () {
            msg.textContent = 'Envoi…';
            postJson('push_essai', { endpoint: s.endpoint }).then(function (d) {
              msg.textContent = d.ok ? 'Envoyé : la notification arrive dans quelques secondes.' : (d.erreur === 'inconnu' ? 'Cet appareil n\'est plus enregistré : désactivez puis réactivez.' : 'L\'envoi a échoué (code ' + (d.code || '?') + ').');
            }).catch(function () { msg.textContent = 'Pas de connexion.'; });
          });
          dsc.addEventListener('click', function () {
            postJson('push_desabo', { endpoint: s.endpoint }).catch(function () {}).then(function () { return s.unsubscribe(); }).then(function () {
              try { localStorage.removeItem('vm-push-nom'); } catch (x) {}
              if (D.abonnes && D.abonnes[nom]) D.abonnes[nom]--; peindreAppareil(); majInvitationCloche();
            });
          });
          var l = el('div', 'nt-boutons'); l.appendChild(ess); l.appendChild(dsc); ap.appendChild(l); ap.appendChild(msg);
          return;
        }
        ap.appendChild(el('p', '', 'Recevez sur cet appareil les messages de Hugo (rendez-vous, informations sur vos dossiers), même quand l\'appli est fermée.'));
        var lab = el('label', 'nt-lab', 'Ces notifications sont pour : ');
        var sel = el('select');
        var o0 = el('option', '', '— choisir —'); o0.value = ''; sel.appendChild(o0);
        (D.elus || []).forEach(function (n) { var o = el('option', '', n); o.value = n; if (n === (nom || moi)) o.selected = true; sel.appendChild(o); });
        lab.appendChild(sel); ap.appendChild(lab);
        var bt = el('button', 'bt-valider nt-activer', '🔔 Activer les notifications'); bt.type = 'button';
        var msg2 = el('p', 'nb');
        bt.addEventListener('click', function () {
          if (!sel.value) { msg2.textContent = 'Choisissez d\'abord votre nom.'; sel.focus(); return; }
          bt.disabled = true; msg2.textContent = 'Votre appareil va vous demander l\'autorisation : répondez « Autoriser ».';
          activerNotifs(sel.value).then(function () { peindreAppareil(); peindreEnvoi(); peindreListe(); bEnv.hidden = !estHugo(); majInvitationCloche(); })
            .catch(function (e) {
              bt.disabled = false;
              msg2.textContent = e && e.message === 'refus' ? 'Autorisation refusée : rien n\'a été activé.' : 'L\'activation n\'a pas marché. Réessayez dans un instant.';
            });
        });
        ap.appendChild(bt); ap.appendChild(msg2);
      });
    }
    peindreAppareil();

    // 3) Envoyer (Hugo)
    var en = el('div', 'nt-envoi'); zone.appendChild(en);
    function peindreEnvoi() {
      en.textContent = '';
      if (!estHugo()) return;
      if (!D.envoi_actif) { en.appendChild(el('p', 'nb', 'Pour activer l\'envoi, ajoutez une ligne \'code_envoi\' => \'…\' dans ~/agenda-data/config.php sur le serveur.')); return; }
      en.appendChild(el('p', 'nb', 'Destinataires (entre parenthèses : nombre d\'appareils où la personne a activé les notifications)'));
      var cases = el('div', 'nt-dest'); var coches = {};
      function caseNom(n, txt) {
        var l = el('label', 'nt-case'); var c = el('input'); c.type = 'checkbox'; c.value = n; coches[n] = c;
        l.appendChild(c); l.appendChild(document.createTextNode(' ' + txt)); cases.appendChild(l); return c;
      }
      var cTous = caseNom('tous', 'Tout le groupe');
      (D.elus || []).forEach(function (n) {
        var k = (D.abonnes || {})[n] || 0;
        caseNom(n, n.replace(' (collaborateur)', '') + ' (' + (k ? k : 'pas encore activé') + ')');
      });
      cTous.addEventListener('change', function () { Object.keys(coches).forEach(function (n) { if (n !== 'tous') { coches[n].disabled = cTous.checked; } }); });
      en.appendChild(cases);
      var sEv = el('select', 'nt-champ'); var o0 = el('option', '', 'Lier à un rendez-vous de l\'agenda (facultatif)'); o0.value = ''; sEv.appendChild(o0);
      var fin = cle(ajout(new Date(), 60));
      D.evenements.filter(function (e) { return e.date >= AUJ && e.date <= fin; }).forEach(function (e) {
        var o = el('option', '', courte(e.date) + (e.heure ? ' ' + hFmt(e.heure) : '') + ' · ' + e.titre); o.value = e.id; sEv.appendChild(o);
      });
      var fT = el('input', 'nt-champ'); fT.placeholder = 'Titre (facultatif)'; fT.maxLength = 80;
      var fX = el('textarea', 'nt-champ'); fX.placeholder = 'Votre message'; fX.maxLength = 300; fX.rows = 3;
      sEv.addEventListener('change', function () {
        var e = D.evenements.filter(function (x) { return x.id === sEv.value; })[0]; if (!e) return;
        fT.value = '📅 ' + e.titre.slice(0, 76);
        var d = dDe(e.date); fX.value = JOURS[d.getDay()] + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()] + (e.heure ? ' à ' + hFmt(e.heure).replace('H', 'h') : '') + (e.lieu ? ' · ' + e.lieu : '');
      });
      var fC = el('input', 'nt-champ'); fC.type = 'password'; fC.placeholder = 'Code d\'envoi'; fC.value = store('vm-code-envoi') || ''; fC.autocomplete = 'off';
      var bt = el('button', 'bt-valider', 'Envoyer'); bt.type = 'button'; var msg = el('p', 'nb');
      [fX, sEv, fT, fC, bt, msg].forEach(function (x) { en.appendChild(x); });
      bt.addEventListener('click', function () {
        var a = cTous.checked ? ['tous'] : Object.keys(coches).filter(function (n) { return n !== 'tous' && coches[n].checked; });
        if (!a.length) { msg.textContent = 'Cochez au moins un destinataire.'; return; }
        if (!fT.value.trim() && !fX.value.trim()) { msg.textContent = 'Écrivez un message.'; fX.focus(); return; }
        bt.disabled = true; msg.textContent = 'Envoi…';
        postJson('push_envoi', { code: fC.value, a: a, titre: fT.value.trim(), texte: fX.value.trim(), ev: sEv.value }).then(function (d) {
          bt.disabled = false;
          if (d.erreur === 'code_envoi') { msg.textContent = 'Code d\'envoi incorrect.'; fC.select(); return; }
          if (!d.ok) { msg.textContent = 'L\'envoi a échoué.'; return; }
          store('vm-code-envoi', fC.value);
          var n = Object.keys(d.recus || {}).reduce(function (s, k) { return s + d.recus[k]; }, 0);
          msg.textContent = '✅ Envoyé sur ' + n + ' appareil' + (n > 1 ? 's' : '') + '.' + ((d.sans || []).length ? ' Pas reçu (notifications non activées) : ' + d.sans.map(function (x) { return x.replace(' (collaborateur)', ''); }).join(', ') + '. Le message reste visible pour eux sous la cloche 🔔.' : '');
          fT.value = ''; fX.value = ''; sEv.value = '';
          charger(); // l'historique se met à jour
        }).catch(function () { bt.disabled = false; msg.textContent = 'Pas de connexion.'; });
      });
    }
    peindreEnvoi();

    // pas encore activé sur cet appareil et pas de message : on montre directement les réglages
    montrer('liste');
    abonnementActuel().then(function (s) { if (!s && !mesNotifs().length && mode === 'liste') montrer('reglage'); });
    document.body.appendChild(bx); placer(); cl.classList.add('ouverte');
    popNotifs = { fermer: fermer };
    setTimeout(function () {
      document.addEventListener('mousedown', horsClic, true); document.addEventListener('touchstart', horsClic, true);
      document.addEventListener('keydown', echap); window.addEventListener('resize', placer); window.addEventListener('scroll', placer, { passive: true });
    }, 0);
  }
  document.getElementById('cloche').addEventListener('click', ouvrirNotifs);
  // Tant que les notifications ne sont pas activées sur cet appareil, la cloche clignote pour inciter à le faire
  function majInvitationCloche() {
    var cl = document.getElementById('cloche'); if (!cl) return;
    if (!PUSH_OK && !(IOS && !INSTALLEE)) { cl.classList.remove('a-activer'); return; } // navigateur incapable : on n'insiste pas
    abonnementActuel().then(function (s) {
      var actif = !!(s && store('vm-push-nom'));
      cl.classList.toggle('a-activer', !actif);
      if (!actif) cl.title = 'Activez les notifications sur cet appareil'; else cl.title = 'Notifications';
      majBulleInvitation(!actif);
    });
  }
  // Petite bulle sous la cloche : « Hugo veut vous envoyer des notifications »
  function majBulleInvitation(montrer) {
    var b = document.getElementById('bulle-notif');
    var ferme = false; try { ferme = sessionStorage.getItem('vm-bulle-fermee') === '1'; } catch (x) {}
    if (!montrer || ferme || /collaborateur/.test(moi || '')) { if (b) b.remove(); return; }
    var k = nonLues();
    var txt = k ? '📩 Hugo vous a envoyé ' + k + ' message' + (k > 1 ? 's' : '') + '. Touchez la cloche pour ' + (k > 1 ? 'les' : 'le') + ' lire et activer les notifications.'
                : '🔔 Hugo Sajhau veut vous envoyer des notifications. Touchez la cloche pour les activer sur cet appareil.';
    if (!b) {
      b = el('div', 'bulle-notif'); b.id = 'bulle-notif'; b.setAttribute('role', 'status');
      var t = el('button', 'bulle-t'); t.type = 'button'; t.addEventListener('click', function () { ouvrirNotifs(); });
      var x = el('button', 'bulle-x', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Masquer'); x.addEventListener('click', function () { try { sessionStorage.setItem('vm-bulle-fermee', '1'); } catch (y) {} b.remove(); });
      b.appendChild(t); b.appendChild(x); document.body.appendChild(b);
    }
    b.querySelector('.bulle-t').textContent = txt;
    var cl = document.getElementById('cloche').getBoundingClientRect();
    b.style.right = Math.max(8, window.innerWidth - cl.right - 14) + 'px';
    if (cl.top > window.innerHeight / 2) { b.style.top = 'auto'; b.style.bottom = (window.innerHeight - cl.top + 12) + 'px'; b.classList.add('vers-haut'); }
    else { b.style.bottom = 'auto'; b.style.top = (cl.bottom + 10) + 'px'; b.classList.remove('vers-haut'); }
  }
  window.addEventListener('resize', function () { var b = document.getElementById('bulle-notif'); if (b) majBulleInvitation(true); });
  majInvitationCloche();
  // une notification arrive pendant que l'appli est ouverte : la cloche se met à jour tout de suite
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', function (e) { if (e.data && e.data.type === 'notif') rafraichirPresences(); });

  // Ouverture depuis une notification : ./?notif=…&ev=…
  var paramsNotif = (function () { try { var q = new URLSearchParams(location.search); return q.get('notif') || q.get('ev') || q.get('chat') ? { n: q.get('notif'), ev: q.get('ev'), chat: q.get('chat') } : null; } catch (e) { return null; } })();
  function suiteNotif() {
    majCloche();
    if (!paramsNotif) return;
    var p = paramsNotif; paramsNotif = null;
    try { history.replaceState(null, '', location.pathname); } catch (e) {}
    if (p.chat) { ouvrirChat(p.chat); return; }
    if (!(p.ev && allerEvenement(p.ev))) ouvrirNotifs();
  }


  // ---------- Messagerie (chat) : chaque élu·e ↔ Hugo ----------
  var ICO_AVION = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M3.4 11.1 19.6 4.3c.8-.3 1.6.4 1.3 1.2l-5.6 15.1c-.3.8-1.4.9-1.8.1l-2.7-5.2-5.3-2.6c-.8-.4-.7-1.5.1-1.8Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="m10.8 15.4 5.6-7.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  function nomHugo() { return (D.elus || []).filter(function (n) { return /collaborateur/.test(n); })[0] || ''; }
  function majBadgeChat(n) {
    var b = document.getElementById('chat-nb'); if (!b) return;
    b.textContent = n > 9 ? '9+' : String(n); b.hidden = !n;
    document.getElementById('chat-bt').classList.toggle('a-des-msg', n > 0);
  }
  function appelChat(action, corps) {
    corps = corps || {}; corps.nom = moi;
    if (estHugo()) { var c = codeHugo(); if (!c) return Promise.reject(new Error('code')); corps.code = c; }
    var req = action === 'chat' ? fetch('api.php?a=chat&' + new URLSearchParams(corps).toString(), { cache: 'no-store' })
      : fetch('api.php?a=' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
    return req.then(function (r) { return r.json(); }).then(function (d) {
      if (d.erreur === 'code') { try { localStorage.removeItem('vm-code-envoi'); } catch (x) {} alert('Code incorrect.'); throw new Error('code'); }
      if (estHugo() && corps.code) store('vm-code-envoi', corps.code);
      return d;
    });
  }
  var chatOuvert = null, PHOTOS_CHAT = {};
  // photo d'un message : chargée en privé (POST) puis gardée en mémoire le temps de la session
  function photoChat(id, avec) {
    var b = el('button', 'chat-photo'); b.type = 'button'; b.setAttribute('aria-label', 'Agrandir la photo');
    var im = el('img'); im.alt = 'Photo envoyée'; b.appendChild(im);
    function montrer(u) { im.src = u; }
    if (PHOTOS_CHAT[id]) montrer(PHOTOS_CHAT[id]);
    else {
      var corps = { nom: moi, id: id, avec: avec || '' }; if (estHugo()) corps.code = store('vm-code-envoi') || '';
      fetch('api.php?a=chat_photo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) })
        .then(function (r) { if (!r.ok) throw new Error(); return r.blob(); }).then(function (bl) { PHOTOS_CHAT[id] = URL.createObjectURL(bl); montrer(PHOTOS_CHAT[id]); })
        .catch(function () { b.textContent = '📷 Photo indisponible'; });
    }
    b.addEventListener('click', function () {
      if (!im.src) return;
      var v = el('div', 'chat-visionneuse'); var g = el('img'); g.src = im.src; g.alt = 'Photo'; v.appendChild(g);
      var x = el('button', 'chat-vis-x', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Fermer'); v.appendChild(x);
      v.addEventListener('click', function () { v.remove(); }); document.body.appendChild(v);
    });
    return b;
  }
  function heureMsg(iso) { var d = new Date(iso), auj = cle(d) === AUJ; return (auj ? '' : d.getDate() + ' ' + MOIS[d.getMonth()].slice(0, 4) + '. ') + ('0' + d.getHours()).slice(-2) + 'h' + ('0' + d.getMinutes()).slice(-2); }
  function ouvrirChat(avec) {
    if (!moi) { ouvrirChoix(); return; }
    if (chatOuvert) chatOuvert.fermer();
    var m = el('div', 'modale chat-m'), bx = el('div', 'modale-boite chat'); bx.setAttribute('role', 'dialog'); bx.setAttribute('aria-label', 'Messagerie');
    var tete = el('div', 'chat-tete'), retour = el('button', 'chat-retour', '←'); retour.type = 'button'; retour.setAttribute('aria-label', 'Retour aux conversations');
    var titre = el('div', 'chat-titre'); var fermerB = el('button', 'chat-fermer', '✕'); fermerB.type = 'button'; fermerB.setAttribute('aria-label', 'Fermer la messagerie');
    tete.appendChild(retour); tete.appendChild(titre); tete.appendChild(fermerB); bx.appendChild(tete);
    var fil = el('div', 'chat-fil'); bx.appendChild(fil);
    var form = el('form', 'chat-form'); var ta = el('textarea', 'chat-saisie'); ta.rows = 1; ta.maxLength = 1000; ta.placeholder = 'Votre message…'; ta.setAttribute('aria-label', 'Votre message');
    var env = el('button', 'chat-env'); env.type = 'submit'; env.innerHTML = ICO_AVION; env.setAttribute('aria-label', 'Envoyer');
    // photo : bouton appareil photo + aperçu avant envoi
    var bPh = el('button', 'chat-ph'); bPh.type = 'button'; bPh.setAttribute('aria-label', 'Joindre une photo'); bPh.title = 'Joindre une photo';
    bPh.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.4-2h5l1.4 2h1.6A2.5 2.5 0 0 1 20 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.6" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
    var fPh = el('input'); fPh.type = 'file'; fPh.accept = 'image/*'; fPh.hidden = true;
    var apercu = el('div', 'chat-apercu'); apercu.hidden = true; var photoData = '';
    bPh.addEventListener('click', function () { fPh.click(); });
    fPh.addEventListener('change', function () {
      var f = fPh.files && fPh.files[0]; if (!f) return;
      reduirePhoto(f).then(function (r) {
        photoData = r.data; apercu.textContent = ''; var im = el('img'); im.src = r.data; im.alt = 'Photo à envoyer'; apercu.appendChild(im);
        var x = el('button', 'chat-apercu-x', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Retirer la photo');
        x.addEventListener('click', function () { photoData = ''; apercu.hidden = true; apercu.textContent = ''; fPh.value = ''; }); apercu.appendChild(x);
        apercu.hidden = false;
      }).catch(function () { alert('Cette image n\'a pas pu être lue.'); });
    });
    form.appendChild(bPh); form.appendChild(fPh); form.appendChild(ta); form.appendChild(env); bx.appendChild(apercu); bx.appendChild(form);
    m.appendChild(bx); document.body.appendChild(m);
    var H = nomHugo(), hugo = estHugo(), cible = avec || '', minuterie = null, signature = '';
    function fermer() { clearInterval(minuterie); m.remove(); chatOuvert = null; rafraichirPresences(); }
    fermerB.addEventListener('click', fermer); m.addEventListener('click', function (e) { if (e.target === m) fermer(); });
    retour.addEventListener('click', function () { cible = ''; signature = ''; peindre(); });
    ta.addEventListener('input', function () { ta.style.height = 'auto'; ta.style.height = Math.min(120, ta.scrollHeight) + 'px'; });
    ta.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); form.requestSubmit(); } });
    form.addEventListener('submit', function (e) {
      e.preventDefault(); var t = ta.value.trim(); if ((!t && !photoData) || !cible) return;
      env.disabled = true;
      var corps = { avec: cible, texte: t }; if (photoData) corps.photo = photoData;
      appelChat('chat_envoi', corps).then(function (d) {
        env.disabled = false; if (!d.ok) { alert('Le message n\'est pas parti. Réessayez.'); return; }
        ta.value = ''; ta.style.height = 'auto'; photoData = ''; apercu.hidden = true; apercu.textContent = ''; fPh.value = ''; charger2();
      }).catch(function () { env.disabled = false; });
    });
    function peindre() {
      var liste = !cible;
      retour.hidden = !cible; form.hidden = liste; if (liste) apercu.hidden = true;
      titre.textContent = liste ? 'Messages' : cible.replace(' (collaborateur)', '');
      fil.textContent = ''; fil.appendChild(el('p', 'chat-attente', 'Chargement…'));
      charger2();
    }
    function charger2() {
      var liste = !cible;
      appelChat('chat', liste ? {} : { avec: cible }).then(function (d) {
        var sig = JSON.stringify(d); if (sig === signature) return; signature = sig;
        fil.textContent = '';
        if (liste) {
          (d.conversations || []).forEach(function (c) {
            var b = el('button', 'chat-conv' + (c.nonlus ? ' nonlu' : '')); b.type = 'button';
            var p = c.nom.split(' ')[0]; var av = el('span', 'chat-av', p.length <= 5 ? p : p.split('-').map(function (x) { return x.charAt(0); }).join(''));
            var tx = el('span', 'chat-conv-t'); tx.appendChild(el('b', '', c.nom.replace(' (collaborateur)', /collaborateur/.test(c.nom) ? ' · collaborateur' : '')));
            tx.appendChild(el('span', '', c.dernier ? (c.dernier.de === moi ? 'Vous : ' : '') + (c.dernier.texte || '📷 Photo') : 'Aucun message pour l\'instant'));
            b.appendChild(av); b.appendChild(tx);
            if (c.nonlus) b.appendChild(el('span', 'chat-pastille', String(c.nonlus)));
            b.addEventListener('click', function () { cible = c.nom; signature = ''; peindre(); });
            fil.appendChild(b);
          });
          return;
        }
        var msgs = d.messages || [];
        if (!msgs.length) fil.appendChild(el('p', 'chat-attente', 'Écrivez le premier message à ' + cible.replace(' (collaborateur)', '') + '. Vous seul·es, tous les deux, voyez cette conversation.'));
        var jourPrec = '';
        msgs.forEach(function (x) {
          var j = x.le.slice(0, 10); if (j !== jourPrec) { jourPrec = j; var dj = new Date(x.le); fil.appendChild(el('div', 'chat-jour', cle(dj) === AUJ ? 'Aujourd\'hui' : JOURS[dj.getDay()] + ' ' + dj.getDate() + ' ' + MOIS[dj.getMonth()])); }
          var mien = x.de === moi, bu = el('div', 'chat-bulle' + (mien ? ' mien' : ''));
          if (x.photo) bu.appendChild(photoChat(x.id, cible));
          if (x.texte) bu.appendChild(el('span', 'chat-texte', x.texte));
          bu.appendChild(el('span', 'chat-h', heureMsg(x.le) + (mien && x.lu ? ' · lu' : '')));
          fil.appendChild(bu);
        });
        fil.scrollTop = fil.scrollHeight;
        if (msgs.some(function (x) { return x.a === moi && !x.lu; })) appelChat('chat_lu', { avec: cible }).then(function () { rafraichirPresences(); }).catch(function () {});
      }).catch(function (e) { if (e && e.message === 'code') fermer(); });
    }
    peindre();
    minuterie = setInterval(charger2, 5000);
    chatOuvert = { fermer: fermer, maj: charger2 };
    if (cible) setTimeout(function () { ta.focus(); }, 100);
  }
  document.getElementById('chat-bt').addEventListener('click', function () { ouvrirChat(); });
  // une notification de message arrive pendant que la messagerie est ouverte : on la met à jour tout de suite
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', function (e) { if (e.data && e.data.type === 'notif' && chatOuvert) chatOuvert.maj(); });

  // ---------- Téléphone : barre flottante en bas (façon Instagram) ----------
  (function () {
    var barre = document.getElementById('barre-bas'), mq = window.matchMedia('(max-width:759px)'), moiZone = document.querySelector('.moi');
    var ICO = {
      jour: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M3.5 10.5 12 4l8.5 6.5V20a1 1 0 0 1-1 1h-5v-6h-5v6h-5a1 1 0 0 1-1-1Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
      agenda: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3.5 10h17M8 3v4M16 3v4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
      recherche: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m15.5 15.5 5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>'
    };
    function bt(v, nom) { var b = el('button', 'bb-bt bb-' + v); b.type = 'button'; b.innerHTML = ICO[v]; b.setAttribute('aria-label', nom); b.title = nom; b.addEventListener('click', function () { vue = v; if (v === 'agenda') formatAg = 'liste'; store('vm-vue', vue); rendre(); window.scrollTo(0, 0); }); return b; }
    var bJ = bt('jour', 'Actualité'), bA = bt('agenda', 'Agenda'), bR = bt('recherche', 'Rechercher');
    var cl = document.getElementById('cloche'), ch = document.getElementById('chat-bt'), co = document.getElementById('compte');
    function placer() {
      if (mq.matches) { barre.hidden = false; barre.appendChild(bJ); barre.appendChild(bA); barre.appendChild(ch); barre.appendChild(bR); barre.appendChild(cl); barre.appendChild(co); document.body.classList.add('avec-barre-bas'); }
      else { barre.hidden = true; moiZone.appendChild(ch); moiZone.appendChild(cl); moiZone.appendChild(co); document.body.classList.remove('avec-barre-bas'); }
    }
    placer(); (mq.addEventListener ? mq.addEventListener('change', placer) : mq.addListener(placer));
    window.majBarreBas = function () { bJ.classList.toggle('on', vue === 'jour'); bA.classList.toggle('on', vue === 'agenda'); bR.classList.toggle('on', vue === 'recherche'); };
  })();

  // ---------- Application installable ----------
  // filet de sécurité : la page ne doit jamais rester décalée sur le côté
  window.addEventListener('scroll', function () { if (window.scrollX !== 0) window.scrollTo(0, window.scrollY); }, { passive: true });
  if ('serviceWorker' in navigator) { window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); }); }
  (function () {
    var installe = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
    if (installe) return;
    var masque = false; try { masque = localStorage.getItem('vm-install-masque') === '1'; } catch (x) {}
    if (masque) return;
    var ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    var ev = null;
    function bandeauInstall(texte, action) {
      if (document.querySelector('.install')) return;
      var b = el('div', 'install'); b.appendChild(el('span', 'install-ico', '📲'));
      var t = el('span', 'install-t'); t.innerHTML = texte; b.appendChild(t);
      if (action) { var go = el('button', 'install-go', 'Installer'); go.type = 'button'; go.addEventListener('click', action); b.appendChild(go); }
      var x = el('button', 'install-x', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Fermer');
      x.addEventListener('click', function () { b.remove(); try { localStorage.setItem('vm-install-masque', '1'); } catch (y) {} });
      b.appendChild(x); document.body.appendChild(b);
    }
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault(); ev = e;
      bandeauInstall('<b>Installer l\'appli</b> sur cet appareil', function () { ev.prompt(); ev.userChoice.finally(function () { var b = document.querySelector('.install'); if (b) b.remove(); }); });
    });
    if (ios && /safari/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent)) {
      setTimeout(function () { bandeauInstall('Pour l\'avoir en appli : touchez <b>Partager</b> <span aria-hidden="true">⎙</span> puis <b>« Sur l\'écran d\'accueil »</b>'); }, 2500);
    }
  })();
})();
