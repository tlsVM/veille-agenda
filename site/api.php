<?php
/*
 * Veille et agenda · Vivre Mieux — serveur de la plateforme
 *
 * Ce fichier ne contient AUCUNE donnée. Les réglages (identifiant de la feuille Google)
 * et les présences des élus sont stockés hors du dépôt GitHub et hors du dossier public,
 * dans ~/agenda-data/ sur le serveur o2switch.
 *
 *   GET  api.php?a=data   → événements, actus, infos de quartier, présences
 *   GET  api.php?a=pres   → présences seulement (rafraîchissement régulier)
 *   POST api.php  a=pres&id=…&nom=…&statut=present|peut|  → enregistre une présence
 *   POST api.php?a=ajout  (JSON)  → ajoute ou corrige un rendez-vous saisi par un élu (+ photo)
 *   POST api.php  a=suppr&id=…&nom=…  → supprime un rendez-vous ajouté
 *   GET  api.php?a=photo&id=…  → photo jointe à un rendez-vous
 *   POST api.php  a=code&code=…  → vérifie le code d'accès du groupe
 *
 *   GET  api.php?a=ics&id=…  → un rendez-vous au format agenda (.ics)
 *   GET  api.php?a=agenda&qui=…&k=…  → agenda personnel d'un élu (abonnement Google, Apple, Outlook)
 *
 * Code d'accès : si config.php contient 'code_acces' => '…', toute la plateforme le demande.
 */

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

const ELUS = [
  'François Briançon', 'Hélène Cabanes', 'Vincent Gibert', 'Inès Goffre-Pedrosa',
  'Régis Godec', 'Isabelle Hardy', 'Anne-Sophie de Surgy', 'Maxime Le Texier',
  'Hugo Sajhau (collaborateur)',
];
const ONGLETS = ['evenements' => 0, 'actus' => 101, 'quartiers' => 102];
const CACHE_SECONDES = 120;

// Dossier des données : /home/<compte>/agenda-data (le site est dans /home/<compte>/repositories/veille-agenda/site)
$DATA = dirname(__DIR__, 3) . '/agenda-data';
if (!is_dir($DATA)) { @mkdir($DATA, 0700, true); }
if (!is_dir("$DATA/cache")) { @mkdir("$DATA/cache", 0700, true); }

function sortir($donnees, $code = 200) {
  http_response_code($code);
  echo json_encode($donnees, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  exit;
}

function config() {
  global $DATA;
  $f = "$DATA/config.php";
  if (!is_file($f)) { return null; }
  try { $c = include $f; } catch (Throwable $e) { return null; } // fichier de réglages mal écrit
  return is_array($c) ? $c : null;
}

// ---------- Lecture de la feuille Google (export CSV, avec cache) ----------

function telecharger($url) {
  if (function_exists('curl_init')) {
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true,
      CURLOPT_TIMEOUT => 15, CURLOPT_USERAGENT => 'VivreMieux-Agenda/1.0']);
    $r = curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    return ($code === 200 && $r !== false) ? $r : null;
  }
  $r = @file_get_contents($url);
  return $r === false ? null : $r;
}

function lireDate($v) {
  $v = trim((string)$v);
  if ($v === '') { return ''; }
  if (preg_match('/^(\d{4})-(\d{1,2})-(\d{1,2})/', $v, $m)) { return sprintf('%04d-%02d-%02d', $m[1], $m[2], $m[3]); }
  if (preg_match('/^(\d{1,2})\/(\d{1,2})\/(\d{4})/', $v, $m)) { return sprintf('%04d-%02d-%02d', $m[3], $m[2], $m[1]); }
  return '';
}

function lireHeure($v) {
  $v = trim((string)$v);
  if (preg_match('/^(\d{1,2})\s*[:hH]\s*(\d{2})?/', $v, $m)) { return sprintf('%02d:%02d', $m[1], isset($m[2]) && $m[2] !== '' ? $m[2] : 0); }
  return '';
}

function lireOnglet($sheetId, $gid) {
  $csv = telecharger("https://docs.google.com/spreadsheets/d/$sheetId/export?format=csv&gid=$gid");
  if ($csv === null || stripos(ltrim($csv), '<!doctype html') === 0 || stripos(ltrim($csv), '<html') === 0) { return null; }
  $f = fopen('php://temp', 'r+'); fwrite($f, $csv); rewind($f);
  $entete = fgetcsv($f);
  if (!$entete) { return []; }
  $entete = array_map(function ($h) { return strtolower(trim(preg_replace('/^\xEF\xBB\xBF/', '', $h))); }, $entete);
  $lignes = [];
  while (($l = fgetcsv($f)) !== false) {
    if (count(array_filter($l, function ($x) { return trim($x) !== ''; })) === 0) { continue; }
    $r = [];
    foreach ($entete as $i => $h) { if ($h !== '') { $r[$h] = isset($l[$i]) ? trim($l[$i]) : ''; } }
    if (isset($r['afficher']) && strtolower($r['afficher']) === 'non') { continue; }
    foreach (['date', 'date_fin'] as $k) { if (isset($r[$k])) { $r[$k] = lireDate($r[$k]); } }
    if (isset($r['heure'])) { $r['heure'] = lireHeure($r['heure']); }
    if (empty($r['date'])) { continue; }
    if (empty($r['id'])) { $r['id'] = 'h' . substr(md5(($r['date'] ?? '') . '|' . ($r['heure'] ?? '') . '|' . ($r['titre'] ?? '')), 0, 8); }
    unset($r['afficher']);
    $lignes[] = $r;
  }
  fclose($f);
  return $lignes;
}

function donnees() {
  global $DATA;
  $cache = "$DATA/cache/donnees.json";
  if (is_file($cache) && time() - filemtime($cache) < CACHE_SECONDES && !isset($_GET['frais'])) {
    $d = json_decode(file_get_contents($cache), true);
    if ($d) { return $d; }
  }
  $c = config();
  if (!$c || empty($c['sheet_id'])) {
    return is_file($cache) ? json_decode(file_get_contents($cache), true) : ['erreur' => 'config'];
  }
  $d = ['maj' => date('c')];
  foreach (ONGLETS as $nom => $gid) {
    $o = lireOnglet($c['sheet_id'], $gid);
    if ($o === null) {
      // feuille injoignable : on garde la dernière version connue
      if (is_file($cache)) { $vieux = json_decode(file_get_contents($cache), true); if ($vieux) { touch($cache); return $vieux; } }
      return ['erreur' => 'feuille'];
    }
    $d[$nom] = $o;
  }
  file_put_contents($cache, json_encode($d, JSON_UNESCAPED_UNICODE), LOCK_EX);
  return $d;
}


// ---------- Agenda Gmail Vivre Mieux → plateforme (adresse secrète iCal dans config.php, clé 'ical') ----------

const ICAL_SECONDES = 600; // relu au plus toutes les 10 minutes

function icalBrut($url) {
  if (function_exists('curl_init')) {
    $h = curl_init($url);
    curl_setopt_array($h, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true, CURLOPT_TIMEOUT => 12, CURLOPT_USERAGENT => 'VeilleAgenda/1.0']);
    $t = curl_exec($h); $ok = curl_getinfo($h, CURLINFO_HTTP_CODE) === 200; curl_close($h);
    return ($ok && is_string($t) && strpos($t, 'BEGIN:VCALENDAR') !== false) ? $t : null;
  }
  $t = @file_get_contents($url);
  return ($t !== false && strpos($t, 'BEGIN:VCALENDAR') !== false) ? $t : null;
}

function icalDate($v, $params) {
  // renvoie [date AAAA-MM-JJ, heure HH:MM ou ''] à l'heure de Paris
  $paris = new DateTimeZone('Europe/Paris');
  if (preg_match('/VALUE=DATE(?!-)/', $params) || preg_match('/^\d{8}$/', $v)) {
    return [substr($v, 0, 4) . '-' . substr($v, 4, 2) . '-' . substr($v, 6, 2), ''];
  }
  try {
    if (substr($v, -1) === 'Z') { $d = new DateTime($v, new DateTimeZone('UTC')); }
    elseif (preg_match('/TZID=([^;:]+)/', $params, $m)) { $d = new DateTime($v, new DateTimeZone(trim($m[1], '"'))); }
    else { $d = new DateTime($v, $paris); }
  } catch (Exception $e) { return ['', '']; }
  $d->setTimezone($paris);
  return [$d->format('Y-m-d'), $d->format('H:i')];
}

function icalTexte($t) {
  $t = str_replace(['\\n', '\\N', '\\,', '\;', '\\\\'], ["\n", "\n", ',', ';', '\\'], $t);
  $t = preg_replace('#<br\s*/?>|</p>#i', "\n", $t);
  $t = html_entity_decode(strip_tags($t), ENT_QUOTES, 'UTF-8');
  return trim($t);
}

function icalType($titre) {
  $t = mb_strtolower($titre);
  $regles = [
    'Commission' => '/commission/u', 'Conseil municipal' => '/conseil municipal/u',
    'Réunion officielle' => '/r[ée]union (publique|de quartier)|r[ée]unions? publiques?/u', 'Concertation' => '/concertation|consultation/u',
    'Inauguration' => '/inauguration/u', 'Cérémonie' => '/c[ée]r[ée]monie|comm[ée]moration|armistice/u', 'Protocole' => '/r[ée]ception|s[ée]ance solennelle|vernissage|c[ée]l[ée]bration|f[êe]te de l.ind[ée]pendance/u',
    'Militant' => '/manif|rassemblement|gr[èe]ve|d[ée]ambulation|mobilisation/u', 'Conférence' => '/conf[ée]rence|d[ée]bat|table ronde|ciné-rencontre|rencontre/u',
    'Culture' => '/concert|festival|spectacle|exposition|th[ée][âa]tre/u',
  ];
  foreach ($regles as $type => $re) { if (preg_match($re, $t)) { return $type; } }
  return 'Autre';
}

function icalEvenements() {
  global $DATA;
  $c = config(); $url = trim((string)(($c ?? [])['ical'] ?? ''));
  if ($url === '') { return []; }
  $cache = "$DATA/cache/ical.json";
  if (is_file($cache) && time() - filemtime($cache) < ICAL_SECONDES && !isset($_GET['frais'])) {
    $p = json_decode(file_get_contents($cache), true); if (is_array($p)) { return $p; }
  }
  $brut = icalBrut($url);
  if ($brut === null) { // agenda injoignable : dernière version connue
    if (is_file($cache)) { touch($cache); $p = json_decode(file_get_contents($cache), true); return is_array($p) ? $p : []; }
    return [];
  }
  $brut = preg_replace("/\r?\n[ \t]/", '', str_replace("\r\n", "\n", $brut)); // lignes repliées
  $min = date('Y-m-d', strtotime('-90 days')); $max = date('Y-m-d', strtotime('+200 days'));
  $out = [];
  foreach (explode('BEGIN:VEVENT', $brut) as $i => $bloc) {
    if ($i === 0) { continue; }
    $bloc = explode('END:VEVENT', $bloc)[0];
    $p = [];
    foreach (explode("\n", $bloc) as $l) {
      if (!preg_match('/^([A-Z-]+)((?:;[^:]*)?):(.*)$/', $l, $m)) { continue; }
      if (!isset($p[$m[1]])) { $p[$m[1]] = [$m[2], $m[3]]; }
    }
    if (empty($p['DTSTART']) || empty($p['SUMMARY'])) { continue; }
    if (isset($p['STATUS']) && strtoupper(trim($p['STATUS'][1])) === 'CANCELLED') { continue; }
    if (isset($p['RRULE'])) { continue; } // événements répétés (ex. réunion de groupe) : gérés par la plateforme
    [$date, $heure] = icalDate(trim($p['DTSTART'][1]), $p['DTSTART'][0]);
    if ($date === '' || $date < $min || $date > $max) { continue; }
    $titre = icalTexte($p['SUMMARY'][1]);
    $titre = trim(preg_replace('/\[cite:[^\]]*\]/i', '', $titre));
    if (preg_match('/r[ée]union de groupe/iu', $titre)) { continue; } // déjà générée par la plateforme le lundi
    $desc = icalTexte($p['DESCRIPTION'][1] ?? '');
    // on retire les liens de visio (Teams, Meet), les codes et les lignes ajoutées par la plateforme
    $lignes = array_filter(explode("\n", $desc), function ($l) {
      return !preg_match('/teams\.microsoft|meet\.google|zoom\.us|num[ée]ro de r[ée]union|code secret|^\s*rejoindre|r[ée]union microsoft teams|participer avec|pr[ée]sent·es\s*:|peut-[êe]tre\s*:|ajout[ée] depuis la plateforme/iu', $l);
    });
    $desc = trim(preg_replace('/\[cite:[^\]]*\]/i', '', implode("\n", $lignes)));
    $lien = '';
    if (preg_match('#https?://[^\s<>"]+#', $desc, $m)) { $lien = rtrim($m[0], '.,;)'); }
    $fin = isset($p['DTEND']) ? icalDate(trim($p['DTEND'][1]), $p['DTEND'][0]) : ['', ''];
    $dateFin = ($fin[0] && $fin[0] > $date && !($heure === '' && $fin[0] === date('Y-m-d', strtotime($date . ' +1 day')))) ? ($heure === '' ? date('Y-m-d', strtotime($fin[0] . ' -1 day')) : $fin[0]) : '';
    $titreAff = trim(preg_replace('/^\s*\[(important|commission|comission)\]\s*/i', '', $titre));
    $out[] = [
      'id' => 'g' . substr(md5(trim($p['UID'][1] ?? ($date . $heure . $titre))), 0, 10),
      'gid' => preg_replace('/@google\.com$/', '', trim($p['UID'][1] ?? '')),
      'date' => $date, 'date_fin' => $dateFin, 'heure' => $heure,
      'type' => icalType($titre), 'titre' => $titreAff ?: $titre,
      'lieu' => trim(preg_replace('/\[cite:[^\]]*\]/i', '', icalTexte($p['LOCATION'][1] ?? ''))),
      'details' => mb_substr($desc, 0, 1500), 'lien' => $lien,
      'source' => 'Agenda Gmail Vivre Mieux', 'important' => preg_match('/\[important\]/i', $titre) ? 'oui' : '',
    ];
  }
  file_put_contents($cache, json_encode($out, JSON_UNESCAPED_UNICODE), LOCK_EX);
  return $out;
}

// Un événement Gmail déjà présent dans le tableau (même jour, heure proche, titre proche) n'est pas ajouté une seconde fois
function motsCles($t) {
  $t = mb_strtolower(preg_replace('/[^\p{L}\p{N} ]+/u', ' ', $t));
  $vide = ['reunion', 'réunion', 'publique', 'quartier', 'toulouse', 'avec', 'pour', 'dans', 'commission', 'important', 'cérémonie', 'ceremonie', 'salon', 'rencontre', 'soirée', 'soiree', 'assemblée', 'générale', 'association', 'associations', 'inauguration', 'exposition', 'festival', 'conseil', 'municipal', 'novembre', 'décembre', 'l\'armistice', 'armistice'];
  return array_values(array_filter(explode(' ', $t), function ($w) use ($vide) { return mb_strlen($w) >= 5 && !in_array($w, $vide, true); }));
}
function fusionIcal($evs) {
  $g = icalEvenements(); if (!$g) { return $evs; }
  $parJour = [];
  foreach ($evs as $i => $e) { $parJour[$e['date'] ?? ''][] = $i; }
  $parGid = [];
  foreach ($evs as $i => $e) { if (!empty($e['gid'])) { $parGid[$e['gid']] = 1; } }
  foreach ($g as $x) {
    // ligne déjà reliée à cet événement Gmail (ex. corrigée depuis l'application) : pas de doublon, même si l'heure diffère
    if (!empty($x['gid']) && isset($parGid[$x['gid']])) { continue; }
    // on cherche la ligne de la plateforme qui correspond le mieux (heure, mots du titre et du lieu)
    $double = null; $meilleur = 0; $memes = [];
    foreach ($parJour[$x['date']] ?? [] as $i) {
      $e = $evs[$i];
      if (!empty($e['gid']) && $e['gid'] !== ($x['gid'] ?? '')) { continue; } // déjà reliée à un autre événement Gmail
      $h1 = $x['heure'] ? strtotime($x['heure']) : null; $h2 = !empty($e['heure']) ? strtotime($e['heure']) : null;
      if ($h1 === null || $h2 === null) { if ($h1 !== $h2) { continue; } $ecart = 0; } else { $ecart = abs($h1 - $h2); if ($ecart > 1800) { continue; } }
      $communs = array_intersect(motsCles($x['titre'] . ' ' . $x['lieu']), motsCles(($e['titre'] ?? '') . ' ' . ($e['lieu'] ?? '') . ' ' . ($e['quartier'] ?? '')));
      $fort = count($communs) >= 2 || array_filter($communs, function ($w) { return mb_strlen($w) >= 8; });
      $generiques = preg_match('/r[ée]union publique|commission/iu', $x['titre']) && preg_match('/r[ée]union publique|commission|^qualit|^[ée]cologie|^vie quotidienne|^petite enfance|^solidarit/iu', $e['titre'] ?? '');
      $egal = mb_strtolower($x['titre']) === mb_strtolower($e['titre'] ?? '');
      if (!$fort && !$generiques && !$egal) { continue; }
      $score = ($ecart === 0 ? 3 : 1) + 2 * count($communs) + ($egal ? 5 : 0) + ($generiques ? 1 : 0);
      if ($score > $meilleur) { $meilleur = $score; $double = $i; }
      if (!$generiques || $fort || $egal) { $memes[] = $i; } // doublons certains (même titre ou mêmes mots)
    }
    if ($double !== null) {
      // même rendez-vous : on garde la ou les lignes de la plateforme, reliées à l'événement Gmail (pour y écrire les présences)
      foreach (array_unique(array_merge([$double], $memes)) as $i) { if (empty($evs[$i]['gid']) && !empty($x['gid'])) { $evs[$i]['gid'] = $x['gid']; } }
    } else { $evs[] = $x; $parJour[$x['date']][] = count($evs) - 1; }
  }
  return $evs;
}


// ---------- Plateforme → agenda Gmail Vivre Mieux (compte de service : ~/agenda-data/google-cle.json) ----------
// Ajoute les événements où au moins une personne est inscrite (et ceux ajoutés avec ➕), et écrit les présences
// dans la description. Ne supprime jamais rien, n'envoie aucun mail aux invités.

const MARQUE_PLATEFORME = '(ajouté depuis la plateforme Veille et agenda)';

function journalGoogle($t) { global $DATA; @file_put_contents("$DATA/journal-google.log", date('c') . "\t$t\n", FILE_APPEND | LOCK_EX); }

function googleJeton() {
  global $DATA;
  $f = "$DATA/google-cle.json"; if (!is_file($f)) { return null; }
  $cache = "$DATA/cache/google-jeton.json";
  if (is_file($cache)) { $j = json_decode(file_get_contents($cache), true); if ($j && $j['exp'] > time() + 60) { return $j['jeton']; } }
  $cle = json_decode(file_get_contents($f), true);
  if (empty($cle['client_email']) || empty($cle['private_key'])) { journalGoogle('clé illisible'); return null; }
  $b64 = function ($s) { return rtrim(strtr(base64_encode($s), '+/', '-_'), '='); };
  $now = time();
  $entete = $b64(json_encode(['alg' => 'RS256', 'typ' => 'JWT']));
  $corps = $b64(json_encode(['iss' => $cle['client_email'], 'scope' => 'https://www.googleapis.com/auth/calendar.events',
    'aud' => 'https://oauth2.googleapis.com/token', 'iat' => $now, 'exp' => $now + 3600]));
  if (!openssl_sign("$entete.$corps", $sig, $cle['private_key'], OPENSSL_ALGO_SHA256)) { journalGoogle('signature impossible'); return null; }
  $h = curl_init('https://oauth2.googleapis.com/token');
  curl_setopt_array($h, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15, CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => http_build_query(['grant_type' => 'urn:ietf:params:oauth:grant-type:jwt-bearer', 'assertion' => "$entete.$corps." . $b64($sig)])]);
  $r = json_decode(curl_exec($h), true); curl_close($h);
  if (empty($r['access_token'])) { journalGoogle('jeton refusé : ' . json_encode($r)); return null; }
  file_put_contents($cache, json_encode(['jeton' => $r['access_token'], 'exp' => $now + (int)($r['expires_in'] ?? 3600)]), LOCK_EX);
  return $r['access_token'];
}

function gapi($methode, $chemin, $corps = null) {
  $jeton = googleJeton(); if (!$jeton) { return null; }
  $c = config(); $cal = rawurlencode(trim((string)(($c ?? [])['calendar_id'] ?? 'toulousevivremieux@gmail.com')));
  $h = curl_init("https://www.googleapis.com/calendar/v3/calendars/$cal/events$chemin");
  $opt = [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15, CURLOPT_CUSTOMREQUEST => $methode,
    CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $jeton, 'Content-Type: application/json']];
  if ($corps !== null) { $opt[CURLOPT_POSTFIELDS] = json_encode($corps, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES); }
  curl_setopt_array($h, $opt);
  $t = curl_exec($h); $code = curl_getinfo($h, CURLINFO_HTTP_CODE); curl_close($h);
  if ($code >= 300) { journalGoogle("$methode $chemin → $code " . substr((string)$t, 0, 300)); return null; }
  return json_decode($t, true) ?: [];
}

function nomCourt($n) {
  $n = preg_replace('/ \(collaborateur\)$/', '', $n); $m = explode(' ', $n);
  $out = []; foreach ($m as $i => $w) { $out[] = ($i < count($m) - 1 && !in_array($w, ['de', 'Le'], true)) ? mb_substr($w, 0, 1) . '.' : $w; }
  return implode(' ', $out);
}

function lignesPresence($ids) {
  $tout = presences(); $p = [];
  foreach ((array)$ids as $id) { foreach ($tout[$id] ?? [] as $n => $st) { if (($p[$n] ?? '') !== 'present') { $p[$n] = $st; } } }
  $pr = []; $pe = [];
  foreach ($p as $n => $s) { if ($s === 'present') { $pr[] = nomCourt($n); } elseif ($s === 'peut') { $pe[] = nomCourt($n); } }
  $l = [];
  if ($pr) { $l[] = '✅ Présent·es : ' . implode(', ', $pr); }
  if ($pe) { $l[] = '❔ Peut-être : ' . implode(', ', $pe); }
  return $l;
}

function sansPresences($desc) {
  // retire les anciennes lignes de présences (texte ou HTML) avant d'écrire les nouvelles
  $desc = preg_replace('/(<br\s*\/?>|\n)*\s*(✅\s*)?Pr[ée]sent·es\s*:[^\n<]*/u', '', (string)$desc);
  $desc = preg_replace('/(<br\s*\/?>|\n)*\s*(❔\s*)?Peut-[êe]tre\s*:[^\n<]*/u', '', $desc);
  return rtrim($desc);
}

// couleurs proposées dans « Ajouter un RDV » → couleur Google correspondante
const COULEURS_AJOUT = ['#b39ddb' => '1', '#3f51b5' => '9', '#039be5' => '7', '#e67c73' => '4', '#e08a1e' => '6',
  '#e00000' => '11', '#a9874f' => '5', '#0b8043' => '10', '#616161' => '8'];

const COULEURS_GOOGLE = ['Réunion de groupe' => '1', 'Association de quartier' => '6', 'Vie associative' => '6', 'Réunion officielle' => '4', 'Concertation' => '4', 'Protocole' => '9', 'Cérémonie' => '9', 'Inauguration' => '9',
  'Commission' => '7', 'Conseil municipal' => '7', 'Conférence' => '10', 'Café-débat' => '10', 'Militant' => '11', 'Culture' => '6'];

function chercherDansGoogle($e) {
  $paris = new DateTimeZone('Europe/Paris');
  $d0 = new DateTime($e['date'] . ' 00:00', $paris); $d1 = (clone $d0)->modify('+1 day');
  $r = gapi('GET', '?singleEvents=true&maxResults=50&timeMin=' . rawurlencode($d0->format('c')) . '&timeMax=' . rawurlencode($d1->format('c')));
  foreach ($r['items'] ?? [] as $g) {
    if (!empty($g['recurringEventId'])) { continue; }
    $h = isset($g['start']['dateTime']) ? (new DateTime($g['start']['dateTime']))->setTimezone($paris)->format('H:i') : '';
    if (($h === '') !== empty($e['heure'])) { continue; }
    if ($h !== '' && abs(strtotime($h) - strtotime($e['heure'])) > 1800) { continue; }
    $t = trim(preg_replace('/^\s*\[(important|commission|comission)\]\s*/iu', '', $g['summary'] ?? ''));
    $communs = array_intersect(motsCles($t . ' ' . ($g['location'] ?? '')), motsCles(($e['titre'] ?? '') . ' ' . ($e['lieu'] ?? '') . ' ' . ($e['quartier'] ?? '')));
    $fort = count($communs) >= 2 || array_filter($communs, function ($w) { return mb_strlen($w) >= 8; });
    if ($fort || mb_strtolower($t) === mb_strtolower($e['titre'] ?? '')) { return $g['id']; }
  }
  return '';
}

function titreGoogle($e) { return (($e['important'] ?? '') === 'oui' ? '[IMPORTANT] ' : '') . $e['titre']; }
function couleurGoogle($e) {
  if (!empty($e['couleur']) && isset(COULEURS_AJOUT[$e['couleur']])) { return COULEURS_AJOUT[$e['couleur']]; }
  return COULEURS_GOOGLE[$e['type'] ?? ''] ?? '';
}

// début et fin au format de l'agenda Google (garde la durée de l'événement Gmail s'il en a une, sinon 1h30)
function horaireGoogle($e, $g = null) {
  if (!empty($e['heure'])) {
    $duree = 90;
    if ($g && isset($g['start']['dateTime'], $g['end']['dateTime'])) { $duree = max(15, (int)round((strtotime($g['end']['dateTime']) - strtotime($g['start']['dateTime'])) / 60)); }
    $deb = new DateTime($e['date'] . ' ' . $e['heure'], new DateTimeZone('Europe/Paris')); $fin = (clone $deb)->modify("+$duree minutes");
    if (!empty($e['date_fin']) && $e['date_fin'] > $e['date']) { $fin = new DateTime($e['date_fin'] . ' ' . $fin->format('H:i'), new DateTimeZone('Europe/Paris')); }
    return ['start' => ['dateTime' => $deb->format('Y-m-d\TH:i:s'), 'timeZone' => 'Europe/Paris'], 'end' => ['dateTime' => $fin->format('Y-m-d\TH:i:s'), 'timeZone' => 'Europe/Paris']];
  }
  $f = new DateTime(!empty($e['date_fin']) ? $e['date_fin'] : $e['date']); $f->modify('+1 day');
  return ['start' => ['date' => $e['date']], 'end' => ['date' => $f->format('Y-m-d')]];
}

// $complet : l'événement a été modifié dans l'application → on recopie aussi titre, lieu, date et heure dans l'agenda Gmail
// $forcer : version de l'événement à écrire (retour à l'original)
function pousserVersGoogle($id, $complet = false, $forcer = null) {
  global $DATA;
  if (!is_file("$DATA/google-cle.json") || !preg_match('/^[a-z0-9]{3,40}$/', $id) || (strpos($id, 'rg') === 0 && !$complet)) { return; }
  $tous = tousEvenements(); $e = null; foreach ($tous as $x) { if ($x['id'] === $id) { $e = $x; break; } }
  if ($forcer) { $e = array_merge($e ?? [], $forcer); }
  if (!$e || ($e['type'] ?? '') === 'Majorité') { return; }
  if ($complet && empty($e['gid']) && strpos($id, 'rg') === 0) { return; } // réunion de groupe générée par l'appli, absente de Gmail : rien à recopier
  // les réunions de groupe ne partent vers Gmail que si un·e élu·e les a ajoutées depuis la plateforme
  if (($e['type'] ?? '') === 'Réunion de groupe' && ($e['ajoute'] ?? '') !== 'oui') { return; }
  // pas encore relié par l'iCal (qui peut avoir du retard) : on cherche directement dans l'agenda Gmail le même jour
  if (empty($e['gid'])) { $e['gid'] = chercherDansGoogle($e); }
  $ids = [$id]; if (!empty($e['gid'])) { foreach ($tous as $x) { if (($x['gid'] ?? '') === $e['gid'] && $x['id'] !== $id) { $ids[] = $x['id']; } } }
  $lignes = lignesPresence($ids); $bloc = $lignes ? "\n\n" . implode("\n", $lignes) : '';
  // 1) événement venu de Gmail : on complète sa description
  if (!empty($e['gid'])) {
    $g = gapi('GET', '/' . rawurlencode($e['gid'])); if ($g === null) { return; }
    $desc = sansPresences($g['description'] ?? '') . $bloc;
    if ($complet) { // modification faite dans l'application : titre, lieu, date et heure recopiés dans Gmail
      $prefixe = preg_match('/^\s*\[(commission|comission)\]/i', $g['summary'] ?? '') ? '[COMMISSION] ' : '';
      $maj = array_merge(['summary' => $prefixe . titreGoogle($e), 'location' => trim(($e['lieu'] ?? '') . (!empty($e['quartier']) ? ' (' . $e['quartier'] . ')' : ''))], horaireGoogle($e, $g));
      if ($desc !== ($g['description'] ?? '')) { $maj['description'] = $desc; }
      if (gapi('PATCH', '/' . rawurlencode($e['gid']) . '?sendUpdates=none', $maj) !== null) { journalGoogle("modifié $id → {$e['date']} " . ($e['heure'] ?? '') . " {$e['titre']}"); }
      return;
    }
    if ($desc !== ($g['description'] ?? '')) { gapi('PATCH', '/' . rawurlencode($e['gid']) . '?sendUpdates=none', ['description' => $desc]); journalGoogle("présences $id → " . implode(' / ', $lignes)); }
    return;
  }
  // 2) événement de la plateforme : déjà poussé ?
  $trouve = gapi('GET', '?privateExtendedProperty=' . rawurlencode('vmid=' . $id) . '&showDeleted=false&maxResults=2');
  if ($trouve === null) { return; }
  $base = trim(($e['details'] ?? '') . (!empty($e['lien']) ? "\n" . $e['lien'] : ''));
  if (!empty($trouve['items'])) {
    $g = $trouve['items'][0];
    $maj = ['description' => trim($base . $bloc . "\n\n" . MARQUE_PLATEFORME), 'summary' => titreGoogle($e)];
    $cid = couleurGoogle($e); if ($cid !== '') { $maj['colorId'] = $cid; }
    if ($complet) { $maj = array_merge($maj, ['location' => trim(($e['lieu'] ?? '') . (!empty($e['quartier']) ? ' (' . $e['quartier'] . ')' : ''))], horaireGoogle($e, $g)); }
    gapi('PATCH', '/' . rawurlencode($g['id']) . '?sendUpdates=none', $maj);
    journalGoogle("maj $id"); return;
  }
  if (!$lignes && ($e['ajoute'] ?? '') !== 'oui') { return; } // personne d'inscrit : on n'encombre pas l'agenda Gmail
  $ev = ['summary' => titreGoogle($e), 'description' => trim($base . $bloc . "\n\n" . MARQUE_PLATEFORME),
    'extendedProperties' => ['private' => ['vmid' => $id]]];
  $lieu = trim(($e['lieu'] ?? '') . (!empty($e['quartier']) ? ' (' . $e['quartier'] . ')' : '')); if ($lieu !== '') { $ev['location'] = $lieu; }
  $cid = couleurGoogle($e); if ($cid !== '') { $ev['colorId'] = $cid; }
  if (!empty($e['heure'])) {
    $deb = new DateTime($e['date'] . ' ' . $e['heure'], new DateTimeZone('Europe/Paris')); $fin = (clone $deb)->modify('+90 minutes');
    $ev['start'] = ['dateTime' => $deb->format('Y-m-d\TH:i:s'), 'timeZone' => 'Europe/Paris'];
    $ev['end'] = ['dateTime' => $fin->format('Y-m-d\TH:i:s'), 'timeZone' => 'Europe/Paris'];
  } else {
    $f = new DateTime(!empty($e['date_fin']) ? $e['date_fin'] : $e['date']); $f->modify('+1 day');
    $ev['start'] = ['date' => $e['date']]; $ev['end'] = ['date' => $f->format('Y-m-d')];
  }
  if (gapi('POST', '?sendUpdates=none', $ev) !== null) { journalGoogle("ajout $id {$e['date']} {$e['titre']}"); }
}

// Répond tout de suite à l'élu, puis met l'agenda Gmail à jour (sans le faire attendre)
function sortirPuisGoogle($donnees, $id, $envoyeur = '', $complet = false, $forcer = null) {
  ignore_user_abort(true);
  echo json_encode($donnees, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  if (function_exists('fastcgi_finish_request')) { fastcgi_finish_request(); } else { @ob_flush(); flush(); }
  if ($envoyeur !== '') { try { envoyerAuxMembres($id, $envoyeur); } catch (Throwable $t) { journalMail('erreur ' . $t->getMessage()); } }
  try { pousserVersGoogle($id, $complet, $forcer); } catch (Throwable $t) { journalGoogle('erreur ' . $t->getMessage()); }
  exit;
}

// ---------- Envoi d'un RDV à tous les membres (mail pro, invitation .ics) ----------
// Les adresses ne sont JAMAIS dans le dépôt : soit 'emails_pro' => [...] dans config.php,
// soit, à défaut, prénom.nom@mairie-toulouse.fr déduit du nom de chaque membre.

function journalMail($t) { global $DATA; @file_put_contents("$DATA/journal-mail.log", date('c') . "\t$t\n", FILE_APPEND | LOCK_EX); }

function emailsMembres() {
  // 'emails_pro' => [...] dans config.php si besoin de corriger ; sinon prénom.nom@mairie-toulouse.fr de chaque membre
  $c = config() ?? []; $l = [];
  if (!empty($c['emails_pro']) && is_array($c['emails_pro'])) { $l = $c['emails_pro']; }
  else {
    foreach (ELUS as $n) {
      $n = preg_replace('/\s*\(.*\)$/', '', $n); $n = strtolower(iconv('UTF-8', 'ASCII//TRANSLIT', $n));
      $p = explode(' ', $n, 2); if (count($p) < 2) { continue; }
      $l[] = preg_replace('/[^a-z-]/', '', $p[0]) . '.' . preg_replace('/[^a-z-]/', '', $p[1]) . '@mairie-toulouse.fr';
    }
  }
  return array_values(array_unique(array_filter(array_map('strtolower', array_map('trim', $l)), function ($m) { return filter_var($m, FILTER_VALIDATE_EMAIL); })));
}

function envoyerAuxMembres($id, $envoyeur) {
  $e = null; foreach (ajouts() as $x) { if ($x['id'] === $id) { $e = $x; break; } }
  if (!$e) { return; }
  $dest = emailsMembres(); if (!$dest) { journalMail("aucun destinataire pour $id"); return; }
  $c = config() ?? [];
  $de = trim((string)($c['mail_from'] ?? 'agenda@vivremieuxtoulouse.fr'));
  $rep = trim((string)($c['mail_reply'] ?? 'toulousevivremieux@gmail.com'));
  $imp = ($e['important'] ?? '') === 'oui';
  $quand = dateLongueFr($e);
  $sujet = ($imp ? '[IMPORTANT] ' : '') . 'Agenda Vivre Mieux : ' . $e['titre'] . ' – ' . $quand;
  $lieu = trim(($e['lieu'] ?? '') . (!empty($e['quartier']) ? ' (' . $e['quartier'] . ')' : ''));
  $texte = "Bonjour,\n\n" . COURTNOM($envoyeur) . " a ajouté ce rendez-vous à l'agenda du groupe :\n\n"
    . ($imp ? "⚠️ IMPORTANT\n" : '') . $e['titre'] . "\n📅 $quand\n" . ($lieu !== '' ? "📍 $lieu\n" : '')
    . (!empty($e['details']) ? "\n" . $e['details'] . "\n" : '') . (!empty($e['lien']) ? "\n" . $e['lien'] . "\n" : '')
    . "\nL'invitation jointe s'ajoute à votre agenda en un clic.\nIndiquez votre présence sur https://agenda.vivremieuxtoulouse.fr\n";
  // invitation iCalendar (METHOD:REQUEST) pour que Outlook / Gmail proposent « Accepter »
  $uid = $id . '@agenda.vivremieuxtoulouse.fr';
  $esc = function ($t) { return str_replace(["\\", ';', ',', "\r", "\n"], ["\\\\", '\\;', '\\,', '', '\\n'], (string)$t); };
  $ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Vivre Mieux//Agenda//FR", "METHOD:REQUEST", "BEGIN:VEVENT", "UID:$uid",
    "DTSTAMP:" . gmdate('Ymd\THis\Z'), "SEQUENCE:" . time()];
  if (!empty($e['heure'])) {
    $deb = new DateTime($e['date'] . ' ' . $e['heure'], new DateTimeZone('Europe/Paris')); $fin = (clone $deb)->modify('+90 minutes');
    $deb->setTimezone(new DateTimeZone('UTC')); $fin->setTimezone(new DateTimeZone('UTC'));
    $ics[] = 'DTSTART:' . $deb->format('Ymd\THis\Z'); $ics[] = 'DTEND:' . $fin->format('Ymd\THis\Z');
  } else {
    $f = new DateTime($e['date']); $f->modify('+1 day');
    $ics[] = 'DTSTART;VALUE=DATE:' . str_replace('-', '', $e['date']); $ics[] = 'DTEND;VALUE=DATE:' . $f->format('Ymd');
  }
  $ics[] = 'SUMMARY:' . $esc(($imp ? '[IMPORTANT] ' : '') . $e['titre']);
  if ($lieu !== '') { $ics[] = 'LOCATION:' . $esc($lieu); }
  $ics[] = 'DESCRIPTION:' . $esc(trim(($e['details'] ?? '') . "\n" . ($e['lien'] ?? '')));
  $ics[] = "ORGANIZER;CN=Vivre Mieux:mailto:$rep";
  foreach ($dest as $m) { $ics[] = "ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:mailto:$m"; }
  if ($imp) { $ics[] = 'PRIORITY:1'; }
  $ics[] = "END:VEVENT"; $ics[] = "END:VCALENDAR";
  $ics = implode("\r\n", array_map(function ($l) { return implode("\r\n ", mb_str_split($l, 60)); }, $ics));
  $b = 'vm' . bin2hex(random_bytes(8));
  $corps = "--$b\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($texte))
    . "--$b\r\nContent-Type: text/calendar; charset=UTF-8; method=REQUEST\r\nContent-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($ics))
    . "--$b\r\nContent-Type: application/ics; name=\"invitation.ics\"\r\nContent-Disposition: attachment; filename=\"invitation.ics\"\r\nContent-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($ics))
    . "--$b--\r\n";
  $ent = "From: =?UTF-8?B?" . base64_encode('Agenda Vivre Mieux') . "?= <$de>\r\nReply-To: $rep\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=\"$b\"";
  $ok = @mail(implode(', ', $dest), '=?UTF-8?B?' . base64_encode($sujet) . '?=', $corps, $ent, '-f' . $de);
  journalMail(($ok ? 'envoyé' : 'ÉCHEC ' . (error_get_last()['message'] ?? '')) . "\t$id\t$envoyeur\t" . count($dest) . " destinataires\t{$e['titre']}");
}

function COURTNOM($n) { return trim(preg_replace('/\s*\(.*\)$/', '', (string)$n)); }

function dateLongueFr($e) {
  $j = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  $m = ['', 'janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  $d = new DateTime($e['date']);
  $t = $j[(int)$d->format('w')] . ' ' . (int)$d->format('j') . ' ' . $m[(int)$d->format('n')] . ' ' . $d->format('Y');
  if (!empty($e['heure'])) { $t .= ' à ' . str_replace(':', 'h', $e['heure']); }
  return $t;
}

// ---------- Présences (fichier JSON hors du dossier public) ----------

function presences() {
  global $DATA;
  $f = "$DATA/presences.json";
  if (!is_file($f)) { return []; }
  $p = json_decode(file_get_contents($f), true);
  return is_array($p) ? $p : [];
}

function enregistrerPresence($id, $nom, $statut) {
  global $DATA;
  $f = "$DATA/presences.json";
  $h = fopen($f, 'c+');
  if (!$h) { sortir(['erreur' => 'ecriture'], 500); }
  flock($h, LOCK_EX);
  $p = json_decode(stream_get_contents($h), true);
  if (!is_array($p)) { $p = []; }
  if ($statut === '') { unset($p[$id][$nom]); if (empty($p[$id])) { unset($p[$id]); } }
  else { $p[$id][$nom] = $statut; }
  ftruncate($h, 0); rewind($h);
  fwrite($h, json_encode($p, JSON_UNESCAPED_UNICODE));
  fflush($h); flock($h, LOCK_UN); fclose($h);
  // journal simple, utile pour vérifier qui a coché quoi
  @file_put_contents("$DATA/journal-presences.log", date('c') . "\t$id\t$nom\t$statut\n", FILE_APPEND | LOCK_EX);
  return $p;
}

// ---------- Recherche presse par quartier (Gemini + recherche Google) ----------
// Une seule recherche par quartier et par jour, gardée en mémoire et partagée par tous.
// Plafond de recherches par jour pour ne jamais dépasser le quota gratuit.
const PRESSE_MAX_PAR_JOUR = 40;

function recherchePresse($quartier) {
  global $DATA;
  $c = config();
  if (!$c || empty($c['gemini_key'])) { return ['erreur' => 'cle']; }
  $jour = date('Y-m-d');
  $slug = substr(preg_replace('/[^a-z0-9]+/', '-', strtolower(iconv('UTF-8', 'ASCII//TRANSLIT', $quartier))), 0, 50);
  $f = "$DATA/cache/presse-$slug-$jour.json";
  if (is_file($f) && !isset($_GET['frais'])) { $d = json_decode(file_get_contents($f), true); if ($d) { $d['memoire'] = true; return $d; } }
  // compteur du jour
  $cpt = "$DATA/cache/presse-compteur-$jour.txt";
  $n = is_file($cpt) ? (int)file_get_contents($cpt) : 0;
  if ($n >= PRESSE_MAX_PAR_JOUR) { return ['erreur' => 'plafond']; }
  file_put_contents($cpt, (string)($n + 1), LOCK_EX);

  // modèle : celui du réglage s'il existe, sinon l'alias « dernier Flash », sinon 2.5 Flash
  $modeles = array_values(array_unique(array_filter([$c['gemini_modele'] ?? '', 'gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.5-flash-lite', 'gemini-flash-lite-latest'])));
  $date = strftime_fr();
  $consigne = "Nous sommes le $date. Cherche les articles de presse publiés aujourd'hui et ces 7 derniers jours qui concernent le quartier « $quartier » à Toulouse (France) : La Dépêche du Midi, Actu Toulouse, France 3 Occitanie, ici Occitanie (France Bleu), Le Journal toulousain, Mediacités, 20 Minutes Toulouse, Toulouse Infos, sites de la Mairie et des associations du quartier.\n"
    . "Ne garde que ce qui parle vraiment de ce quartier de Toulouse (pas d'homonymes ailleurs). N'invente rien : si tu ne trouves rien, réponds seulement AUCUN.\n"
    . "Réponds uniquement par des lignes, du plus récent au plus ancien, au format exact :\n"
    . "AAAA-MM-JJ | Média | Titre de l'article | Résumé factuel en une ou deux phrases | URL de l'article\n"
    . "Maximum 10 lignes, en français, sans autre texte.";
  $corps = json_encode([
    'contents' => [['parts' => [['text' => $consigne]]]],
    'tools' => [['google_search' => new stdClass()]],
    'generationConfig' => ['temperature' => 0.2],
  ], JSON_UNESCAPED_UNICODE);
  $r = null; $code = 0; $detail = '';
  foreach ($modeles as $modele) {
    $ch = curl_init("https://generativelanguage.googleapis.com/v1beta/models/$modele:generateContent");
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true, CURLOPT_TIMEOUT => 60,
      CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'x-goog-api-key: ' . $c['gemini_key']], CURLOPT_POSTFIELDS => $corps]);
    $r = curl_exec($ch); $code = curl_getinfo($ch, CURLINFO_HTTP_CODE); $cerr = curl_error($ch); curl_close($ch);
    if ($code === 200 && $r) { break; }
    $e = json_decode((string)$r, true);
    $detail = "$modele : " . ($e['error']['message'] ?? ($cerr ?: 'réponse vide'));
    @file_put_contents("$DATA/journal-presse.log", date('c') . "\t$quartier\t$code\t$detail\n", FILE_APPEND | LOCK_EX);
    if ($code !== 404 && $code !== 429) { break; } // modèle inexistant ou sans quota gratuit : on essaie le suivant
  }
  if ($code === 429) { return ['erreur' => 'quota', 'detail' => $detail]; }
  if ($code !== 200 || !$r) { return ['erreur' => 'gemini', 'code' => $code, 'detail' => $detail]; }
  $j = json_decode($r, true);
  $texte = '';
  foreach (($j['candidates'][0]['content']['parts'] ?? []) as $p) { $texte .= $p['text'] ?? ''; }
  $articles = [];
  foreach (preg_split('/\r?\n/', $texte) as $l) {
    $l = trim($l, " \t*-•");
    $x = array_map('trim', explode('|', $l));
    if (count($x) >= 4 && preg_match('/^\d{4}-\d{2}-\d{2}$/', $x[0])) {
      $url = isset($x[4]) && preg_match('#^https?://#', $x[4]) ? $x[4] : '';
      $articles[] = ['date' => $x[0], 'media' => $x[1], 'titre' => $x[2], 'resume' => $x[3], 'lien' => $url];
    }
  }
  // sources réellement consultées par la recherche Google (liens vérifiables)
  $sources = [];
  foreach (($j['candidates'][0]['groundingMetadata']['groundingChunks'] ?? []) as $g) {
    if (!empty($g['web']['uri'])) { $sources[] = ['titre' => $g['web']['title'] ?? 'source', 'lien' => $g['web']['uri']]; }
  }
  $d = ['quartier' => $quartier, 'le' => date('c'), 'articles' => $articles, 'sources' => array_slice($sources, 0, 12),
        'brut' => $articles ? '' : (stripos($texte, 'AUCUN') !== false ? '' : trim($texte))];
  file_put_contents($f, json_encode($d, JSON_UNESCAPED_UNICODE), LOCK_EX);
  return $d;
}
function strftime_fr() {
  $m = ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
  return date('j') . ' ' . $m[(int)date('n') - 1] . ' ' . date('Y');
}

// ---------- Code d'accès du groupe ----------

function codeAttendu() { $c = config(); return trim((string)(($c ?? [])['code_acces'] ?? '')); }
function codeOk() {
  $att = codeAttendu();
  if ($att === '') { return true; } // pas encore de code choisi : plateforme ouverte (lecture seule pour les ajouts)
  return hash_equals($att, (string)($_COOKIE['vmcode'] ?? ''));
}

// ---------- Rendez-vous ajoutés par les élus (fichier JSON + photos hors du dossier public) ----------

const TYPES_AJOUT = ['Réunion publique', 'Concertation', 'Association de quartier', 'Vie associative', 'Militant', 'Culture',
  'Conférence', 'Café-débat', 'Commission', 'Conseil municipal', 'Inauguration', 'Cérémonie', 'Protocole', 'Réunion de groupe', 'Mairie', 'Autre'];

function ajouts() {
  global $DATA;
  $f = "$DATA/ajouts.json";
  if (!is_file($f)) { return []; }
  $p = json_decode(file_get_contents($f), true);
  return is_array($p) ? $p : [];
}

function modifierAjouts($fn) {
  global $DATA;
  $h = fopen("$DATA/ajouts.json", 'c+');
  if (!$h) { sortir(['erreur' => 'ecriture'], 500); }
  flock($h, LOCK_EX);
  $p = json_decode(stream_get_contents($h), true);
  if (!is_array($p)) { $p = []; }
  $p = $fn($p);
  ftruncate($h, 0); rewind($h);
  fwrite($h, json_encode(array_values($p), JSON_UNESCAPED_UNICODE));
  fflush($h); flock($h, LOCK_UN); fclose($h);
  return $p;
}

function champ($d, $k, $max) {
  $v = trim(preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F]/u', '', (string)($d[$k] ?? '')));
  return mb_substr($v, 0, $max);
}

function enregistrerAjout() {
  global $DATA;
  $d = json_decode(file_get_contents('php://input'), true);
  if (!is_array($d)) { sortir(['erreur' => 'format'], 400); }
  $nom = (string)($d['nom'] ?? '');
  if (!in_array($nom, ELUS, true)) { sortir(['erreur' => 'nom'], 400); }
  $e = [
    'date' => lireDate(champ($d, 'date', 10)), 'heure' => lireHeure(champ($d, 'heure', 5)),
    'titre' => champ($d, 'titre', 160), 'lieu' => champ($d, 'lieu', 200), 'quartier' => champ($d, 'quartier', 80),
    'lien' => champ($d, 'lien', 400), 'details' => champ($d, 'details', 1500), 'type' => champ($d, 'type', 40),
  ];
  if ($e['date'] === '' || $e['titre'] === '') { sortir(['erreur' => 'champs'], 400); }
  if (!in_array($e['type'], TYPES_AJOUT, true)) { $e['type'] = 'Autre'; }
  if ($e['lien'] !== '' && !preg_match('#^https?://#i', $e['lien'])) { $e['lien'] = ''; }
  $e['important'] = (($d['important'] ?? '') === 'oui') ? 'oui' : '';
  $coul = strtolower((string)($d['couleur'] ?? '')); $e['couleur'] = isset(COULEURS_AJOUT[$coul]) ? $coul : '';
  $envoyer = (($d['envoyer'] ?? '') === 'oui');
  $id = (string)($d['id'] ?? '');
  if ($id !== '' && !preg_match('/^u[a-f0-9]{10}$/', $id)) { sortir(['erreur' => 'id'], 400); }
  $nouveau = $id === '';
  if ($nouveau) { $id = 'u' . bin2hex(random_bytes(5)); }

  // Photo (JPEG déjà réduite par le téléphone), facultative
  $photo = (string)($d['photo'] ?? '');
  if ($photo !== '' && $photo !== 'garder') {
    if (!is_dir("$DATA/photos")) { @mkdir("$DATA/photos", 0700, true); }
    $bin = base64_decode(preg_replace('#^data:image/jpeg;base64,#', '', $photo), true);
    if ($bin === false || strlen($bin) > 4000000) { sortir(['erreur' => 'photo'], 400); }
    $info = @getimagesizefromstring($bin);
    if (!$info || $info[2] !== IMAGETYPE_JPEG) { sortir(['erreur' => 'photo'], 400); }
    file_put_contents("$DATA/photos/$id.jpg", $bin, LOCK_EX);
  }
  if ($photo === 'retirer') { @unlink("$DATA/photos/$id.jpg"); }

  modifierAjouts(function ($p) use ($e, $id, $nom, $nouveau, $DATA) {
    $e['id'] = $id; $e['ajoute'] = 'oui'; $e['photo'] = is_file("$DATA/photos/$id.jpg") ? 'oui' : '';
    foreach ($p as $i => $x) {
      if ($x['id'] === $id) { $e['auteur'] = $x['auteur']; $e['cree'] = $x['cree']; $e['modifie'] = date('c'); $p[$i] = $e; return $p; }
    }
    $e['auteur'] = $nom; $e['cree'] = date('c'); $p[] = $e; return $p;
  });
  @file_put_contents("$DATA/journal-ajouts.log", date('c') . "\t" . ($nouveau ? 'ajout' : 'modif') . "\t$id\t$nom\t{$e['date']}\t{$e['titre']}\n", FILE_APPEND | LOCK_EX);
  sortirPuisGoogle(['ok' => true, 'id' => $id, 'envoi' => $envoyer], $id, $envoyer ? $nom : '', !$nouveau);
}

// ---------- Export vers les agendas personnels (Google, Apple, Outlook) ----------

function secretIcs() {
  global $DATA;
  $f = "$DATA/secret-agenda.txt";
  if (!is_file($f)) { file_put_contents($f, bin2hex(random_bytes(16)), LOCK_EX); @chmod($f, 0600); }
  return trim(file_get_contents($f));
}
function cleIcs($nom) { return substr(hash_hmac('sha256', $nom, secretIcs()), 0, 20); }

// Événements supprimés par Hugo (masqués pour tout le monde) : ~/agenda-data/masques.json
function masques() { global $DATA; $f = "$DATA/masques.json"; if (!is_file($f)) { return []; } $m = json_decode(file_get_contents($f), true); return is_array($m) ? $m : []; }
function sansMasques($evs) { $m = masques(); if (!$m) { return $evs; } return array_values(array_filter($evs, function ($e) use ($m) { return !isset($m[$e['id'] ?? '']); })); }

// Événements corrigés par Hugo depuis l'application (horaire, titre, lieu…) : ~/agenda-data/corrections.json
// La feuille Google et l'agenda Gmail ne sont pas réécrits : la correction s'applique par-dessus, à chaque lecture.
const CHAMPS_CORRECTION = ['titre', 'date', 'heure', 'date_fin', 'lieu', 'quartier', 'type', 'lien', 'details', 'important', 'couleur'];
function corrections() { global $DATA; $f = "$DATA/corrections.json"; if (!is_file($f)) { return []; } $c = json_decode(file_get_contents($f), true); return is_array($c) ? $c : []; }
function versionCorrections() { global $DATA; $f = "$DATA/corrections.json"; return is_file($f) ? (string)filemtime($f) : ''; }
function avecCorrections($evs, $creerReunions = false) {
  $c = corrections(); if (!$c) { return $evs; }
  $vus = [];
  foreach ($evs as &$e) {
    $id = $e['id'] ?? ''; if (!isset($c[$id])) { continue; }
    foreach (CHAMPS_CORRECTION as $k) { if (array_key_exists($k, $c[$id])) { $e[$k] = $c[$id][$k]; } }
    if (!empty($c[$id]['gid']) && empty($e['gid'])) { $e['gid'] = $c[$id]['gid']; } // reste relié à l'agenda Gmail même si l'heure a changé
    $e['corrige'] = 'oui'; $vus[$id] = 1;
  }
  unset($e);
  if ($creerReunions) { // réunion de groupe du lundi (générée par l'application) déplacée ou modifiée
    foreach ($c as $id => $x) {
      if (!isset($vus[$id]) && preg_match('/^rg\d{8}$/', $id)) {
        $r = ['id' => $id, 'type' => 'Réunion de groupe', 'titre' => 'Réunion de groupe Vivre Mieux', 'lieu' => '', 'details' => '', 'corrige' => 'oui'];
        foreach (CHAMPS_CORRECTION as $k) { if (array_key_exists($k, $x)) { $r[$k] = $x[$k]; } }
        if (!empty($r['date'])) { $evs[] = $r; }
      }
    }
  }
  return $evs;
}
// liste complète des événements, telle que l'application l'affiche
function listeEvenements($d) {
  $brut = array_merge($d['evenements'] ?? [], ajouts());
  return sansMasques(avecCorrections(fusionIcal(avecCorrections($brut)), true));
}

function tousEvenements() {
  $d = donnees();
  $evs = listeEvenements($d);
  $ids = [];
  foreach ($evs as $e) { $ids[$e['id']] = 1; }
  $m0 = masques();
  foreach (array_keys(presences()) as $id) { // réunions de groupe du lundi (créées par l'application)
    if (!isset($ids[$id]) && !isset($m0[$id]) && preg_match('/^rg(\d{4})(\d{2})(\d{2})$/', $id, $m)) {
      $evs[] = ['id' => $id, 'date' => "$m[1]-$m[2]-$m[3]", 'heure' => '12:30', 'type' => 'Réunion de groupe', 'titre' => 'Réunion de groupe Vivre Mieux', 'lieu' => '', 'details' => ''];
    }
  }
  return $evs;
}

function icsTexte($t) { return str_replace(["\\", ';', ',', "\r\n", "\n"], ["\\\\", '\;', '\,', '\n', '\n'], (string)$t); }
function icsLigne($l) { // lignes de 75 octets au plus
  $out = ''; while (strlen($l) > 74) { $n = 74; while ($n > 0 && (ord($l[$n]) & 0xC0) === 0x80) { $n--; } $out .= substr($l, 0, $n) . "\r\n "; $l = substr($l, $n); }
  return $out . $l . "\r\n";
}
function icsEvenement($e, $prefixe = '') {
  $l = ['BEGIN:VEVENT', 'UID:' . $e['id'] . '@agenda.vivremieuxtoulouse.fr', 'DTSTAMP:' . gmdate('Ymd\THis\Z')];
  $d = str_replace('-', '', $e['date']);
  if (!empty($e['heure'])) {
    $deb = new DateTime($e['date'] . ' ' . $e['heure'], new DateTimeZone('Europe/Paris'));
    $fin = (clone $deb)->modify('+90 minutes');
    $l[] = 'DTSTART;TZID=Europe/Paris:' . $deb->format('Ymd\THis');
    $l[] = 'DTEND;TZID=Europe/Paris:' . $fin->format('Ymd\THis');
  } else {
    $f = new DateTime(!empty($e['date_fin']) ? $e['date_fin'] : $e['date']); $f->modify('+1 day');
    $l[] = 'DTSTART;VALUE=DATE:' . $d; $l[] = 'DTEND;VALUE=DATE:' . $f->format('Ymd');
  }
  $l[] = 'SUMMARY:' . icsTexte($prefixe . ($e['titre'] ?? ''));
  $lieu = trim(($e['lieu'] ?? '') . (!empty($e['quartier']) ? ' (' . $e['quartier'] . ')' : ''));
  if ($lieu !== '') { $l[] = 'LOCATION:' . icsTexte($lieu); }
  $desc = trim(($e['details'] ?? '') . (!empty($e['lien']) ? "\n" . $e['lien'] : ''));
  if ($desc !== '') { $l[] = 'DESCRIPTION:' . icsTexte($desc); }
  if (!empty($e['lien']) && preg_match('#^https?://#', $e['lien'])) { $l[] = 'URL:' . $e['lien']; }
  $l[] = 'END:VEVENT';
  return implode('', array_map('icsLigne', $l));
}
function sortirIcs($nomCal, $evsIcs, $fichier) {
  header('Content-Type: text/calendar; charset=utf-8');
  header('Content-Disposition: inline; filename="' . $fichier . '"');
  header('Cache-Control: no-cache');
  echo "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Vivre Mieux Toulouse//Veille et agenda//FR\r\nCALSCALE:GREGORIAN\r\nMETHOD:PUBLISH\r\n";
  echo icsLigne('X-WR-CALNAME:' . icsTexte($nomCal)) . "X-WR-TIMEZONE:Europe/Paris\r\nREFRESH-INTERVAL;VALUE=DURATION:PT1H\r\nX-PUBLISHED-TTL:PT1H\r\n";
  echo "BEGIN:VTIMEZONE\r\nTZID:Europe/Paris\r\nBEGIN:DAYLIGHT\r\nTZOFFSETFROM:+0100\r\nTZOFFSETTO:+0200\r\nTZNAME:CEST\r\nDTSTART:19700329T020000\r\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU\r\nEND:DAYLIGHT\r\nBEGIN:STANDARD\r\nTZOFFSETFROM:+0200\r\nTZOFFSETTO:+0100\r\nTZNAME:CET\r\nDTSTART:19701025T030000\r\nRRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU\r\nEND:STANDARD\r\nEND:VTIMEZONE\r\n";
  echo $evsIcs . "END:VCALENDAR\r\n";
  exit;
}

// ---------- Notifications sur téléphone et ordinateur (Web Push, sans service payant) ----------
// Les clés VAPID sont créées automatiquement dans ~/agenda-data/vapid.json au premier usage.
// Les abonnements (un par appareil) sont dans ~/agenda-data/push-abonnements.json, l'historique dans notifications.json.
// Envoi réservé à Hugo : 'code_envoi' => '…' dans config.php.

function b64u($s) { return rtrim(strtr(base64_encode($s), '+/', '-_'), '='); }
function b64uDec($s) { return base64_decode(strtr((string)$s, '-_', '+/') . str_repeat('=', (4 - strlen((string)$s) % 4) % 4), true); }
function journalPush($t) { global $DATA; @file_put_contents("$DATA/journal-push.log", date('c') . "\t$t\n", FILE_APPEND | LOCK_EX); }

function pointBrut($cle) { // clé EC P-256 → point public non compressé (65 octets)
  $d = openssl_pkey_get_details($cle);
  return "\x04" . str_pad($d['ec']['x'], 32, "\0", STR_PAD_LEFT) . str_pad($d['ec']['y'], 32, "\0", STR_PAD_LEFT);
}
function clePubliqueDepuisPoint($p) { // point non compressé → clé OpenSSL (format SPKI)
  $der = hex2bin('3059301306072a8648ce3d020106082a8648ce3d030107034200') . $p;
  return openssl_pkey_get_public("-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END PUBLIC KEY-----\n");
}
function nouvelleCleEC() { return openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]); }

function vapid() {
  global $DATA;
  $f = "$DATA/vapid.json";
  if (is_file($f)) { $v = json_decode(file_get_contents($f), true); if (!empty($v['pem']) && !empty($v['pub'])) { return $v; } }
  $k = nouvelleCleEC(); if (!$k) { return null; }
  openssl_pkey_export($k, $pem);
  $v = ['pem' => $pem, 'pub' => b64u(pointBrut($k)), 'cree' => date('c')];
  file_put_contents($f, json_encode($v), LOCK_EX); @chmod($f, 0600);
  return $v;
}

function signatureBrute($der) { // signature ECDSA DER → r||s (64 octets) pour le JWT
  $pos = 3; if (ord($der[1]) & 0x80) { $pos++; }
  $lr = ord($der[$pos]); $r = substr($der, $pos + 1, $lr); $pos += 1 + $lr + 1;
  $ls = ord($der[$pos]); $s = substr($der, $pos + 1, $ls);
  return str_pad(ltrim($r, "\0"), 32, "\0", STR_PAD_LEFT) . str_pad(ltrim($s, "\0"), 32, "\0", STR_PAD_LEFT);
}

function jwtVapid($endpoint, $v) {
  $u = parse_url($endpoint); $aud = $u['scheme'] . '://' . $u['host'];
  $c = config() ?? []; $sub = 'mailto:' . trim((string)($c['mail_reply'] ?? 'toulousevivremieux@gmail.com'));
  $t = b64u(json_encode(['typ' => 'JWT', 'alg' => 'ES256'])) . '.' . b64u(json_encode(['aud' => $aud, 'exp' => time() + 12 * 3600, 'sub' => $sub], JSON_UNESCAPED_SLASHES));
  if (!openssl_sign($t, $der, openssl_pkey_get_private($v['pem']), OPENSSL_ALGO_SHA256)) { return null; }
  return $t . '.' . b64u(signatureBrute($der));
}

// Chiffrement du message (RFC 8291, aes128gcm) : seul l'appareil destinataire peut le lire
function chiffrerPush($texte, $p256dh, $auth) {
  $ua = b64uDec($p256dh); $secret = b64uDec($auth);
  if (strlen((string)$ua) !== 65 || strlen((string)$secret) !== 16) { return null; }
  $eph = nouvelleCleEC(); $as = pointBrut($eph);
  $partage = openssl_pkey_derive(clePubliqueDepuisPoint($ua), $eph, 32);
  if ($partage === false) { return null; }
  $ikm = hash_hkdf('sha256', $partage, 32, "WebPush: info\0" . $ua . $as, $secret);
  $sel = random_bytes(16);
  $cek = hash_hkdf('sha256', $ikm, 16, "Content-Encoding: aes128gcm\0", $sel);
  $nonce = hash_hkdf('sha256', $ikm, 12, "Content-Encoding: nonce\0", $sel);
  $chiffre = openssl_encrypt($texte . "\x02", 'aes-128-gcm', $cek, OPENSSL_RAW_DATA, $nonce, $tag);
  return $sel . pack('N', 4096) . chr(65) . $as . $chiffre . $tag;
}

function endpointAutorise($e) { // seuls les services de notification des navigateurs (pas d'appel vers n'importe quelle adresse)
  $h = strtolower((string)parse_url((string)$e, PHP_URL_HOST));
  return strpos((string)$e, 'https://') === 0 && strlen($e) < 1000 &&
    preg_match('/(^|\.)(fcm\.googleapis\.com|android\.googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/', $h);
}

function envoyerUnPush($ab, $donnees) {
  $v = vapid(); if (!$v) { return 0; }
  $corps = chiffrerPush(json_encode($donnees, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $ab['p256dh'], $ab['auth']);
  $jwt = jwtVapid($ab['endpoint'], $v);
  if ($corps === null || $jwt === null) { journalPush('chiffrement impossible ' . substr($ab['endpoint'], 0, 60)); return 0; }
  $h = curl_init($ab['endpoint']);
  curl_setopt_array($h, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 10, CURLOPT_POST => true, CURLOPT_POSTFIELDS => $corps,
    CURLOPT_HTTPHEADER => ['Authorization: vapid t=' . $jwt . ', k=' . $v['pub'], 'Content-Encoding: aes128gcm',
      'Content-Type: application/octet-stream', 'TTL: 172800', 'Urgency: high']]);
  $r = curl_exec($h); $code = curl_getinfo($h, CURLINFO_HTTP_CODE); curl_close($h);
  if ($code >= 300) { journalPush("$code " . ($ab['nom'] ?? '') . ' ' . substr((string)$r, 0, 200)); }
  return $code;
}

function abonnements() { global $DATA; $f = "$DATA/push-abonnements.json"; if (!is_file($f)) { return []; } $p = json_decode(file_get_contents($f), true); return is_array($p) ? $p : []; }
function modifierAbonnements($fn) {
  global $DATA;
  $h = fopen("$DATA/push-abonnements.json", 'c+'); if (!$h) { sortir(['erreur' => 'ecriture'], 500); }
  flock($h, LOCK_EX); $p = json_decode(stream_get_contents($h), true); if (!is_array($p)) { $p = []; }
  $p = $fn($p);
  ftruncate($h, 0); rewind($h); fwrite($h, json_encode($p, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)); fflush($h); flock($h, LOCK_UN); fclose($h);
  return $p;
}
function cleAbo($endpoint) { return substr(hash('sha256', (string)$endpoint), 0, 24); }

function historiqueNotifs() { global $DATA; $f = "$DATA/notifications.json"; if (!is_file($f)) { return []; } $p = json_decode(file_get_contents($f), true); return is_array($p) ? $p : []; }


function notifsRecentes() { return array_values(array_filter(historiqueNotifs(), function ($n) { return strtotime($n['le']) > time() - 60 * 86400; })); }
// Lu / effacé, par personne (même état sur tous ses appareils)
function notifEtat() { global $DATA; $f = "$DATA/notifs-etat.json"; if (!is_file($f)) { return new stdClass(); } $p = json_decode(file_get_contents($f), true); return is_array($p) && $p ? $p : new stdClass(); }

// Envoie à une liste de noms (ou à tous) ; retire les appareils qui se sont désabonnés
function envoyerNotification($noms, $titre, $texte, $ev, $lienN = '', $chat = '') {
  global $DATA;
  $tous = in_array('tous', $noms, true);
  $id = 'n' . bin2hex(random_bytes(5));
  $url = $chat !== '' ? './?chat=' . rawurlencode($chat) : './?notif=' . $id . ($ev !== '' ? '&ev=' . rawurlencode($ev) : '');
  $donnees = ['titre' => $titre, 'texte' => $texte, 'url' => $url, 'tag' => $id];
  $recus = []; $morts = [];
  foreach (abonnements() as $k => $ab) {
    if (!$tous && !in_array($ab['nom'], $noms, true)) { continue; }
    $code = envoyerUnPush($ab, $donnees);
    if ($code >= 200 && $code < 300) { $recus[$ab['nom']] = ($recus[$ab['nom']] ?? 0) + 1; }
    elseif ($code === 404 || $code === 410) { $morts[] = $k; }
  }
  if ($morts) { modifierAbonnements(function ($p) use ($morts) { foreach ($morts as $k) { unset($p[$k]); } return $p; }); }
  $dest = $tous ? ['tous'] : array_values($noms);
  $h = fopen("$DATA/notifications.json", 'c+');
  if ($h) {
    flock($h, LOCK_EX); $p = json_decode(stream_get_contents($h), true); if (!is_array($p)) { $p = []; }
    array_unshift($p, ['id' => $id, 'le' => date('c'), 'a' => $dest, 'titre' => $titre, 'texte' => $texte, 'ev' => $ev, 'lien' => $lienN, 'chat' => $chat]);
    $p = array_slice($p, 0, 200);
    ftruncate($h, 0); rewind($h); fwrite($h, json_encode($p, JSON_UNESCAPED_UNICODE)); fflush($h); flock($h, LOCK_UN); fclose($h);
  }
  journalPush("envoi $id → " . implode(', ', $dest) . " : " . array_sum($recus) . " appareil(s) · $titre");
  $cibles = $tous ? array_values(array_filter(ELUS, function ($n) { return strpos($n, 'collaborateur') === false; })) : $dest;
  return ['ok' => true, 'recus' => $recus, 'sans' => array_values(array_filter($cibles, function ($n) use ($recus) { return empty($recus[$n]); }))];
}

// ---------- Messagerie : chaque élu·e ↔ Hugo (et Hugo ↔ chaque élu·e) ----------
// ~/agenda-data/chat.json : [{id, de, a, texte, le, lu}]
function hugo() { foreach (ELUS as $n) { if (strpos($n, 'collaborateur') !== false) { return $n; } } return ''; }
function messagesChat() { global $DATA; $f = "$DATA/chat.json"; if (!is_file($f)) { return []; } $m = json_decode(file_get_contents($f), true); return is_array($m) ? $m : []; }
function modifierChat($fn) {
  global $DATA;
  $h = fopen("$DATA/chat.json", 'c+'); if (!$h) { sortir(['erreur' => 'ecriture'], 500); }
  flock($h, LOCK_EX); $m = json_decode(stream_get_contents($h), true); if (!is_array($m)) { $m = []; }
  $m = $fn($m); $m = array_slice($m, -3000);
  ftruncate($h, 0); rewind($h); fwrite($h, json_encode($m, JSON_UNESCAPED_UNICODE)); fflush($h); flock($h, LOCK_UN); fclose($h);
  return $m;
}
function codeHugoOk($c) { $att = trim((string)((config() ?? [])['code_envoi'] ?? '')); return $att !== '' && hash_equals($att, (string)$c); }
function chatNonLus($nom) { $n = 0; foreach (messagesChat() as $x) { if ($x['a'] === $nom && empty($x['lu'])) { $n++; } } return $n; }

// ---------- Aiguillage ----------

$a = $_REQUEST['a'] ?? 'data';

if ($a === 'code') {
  $att = codeAttendu();
  $ok = $att !== '' && hash_equals($att, (string)($_POST['code'] ?? ''));
  if (!$ok) { sleep(1); } // ralentit les essais au hasard
  sortir(['ok' => $ok]);
}

// Abonnement personnel : protégé par une clé propre à chaque élu (les applications d'agenda ne connaissent pas le code d'accès)
if ($a === 'agenda') {
  $qui = (string)($_GET['qui'] ?? '');
  if (!in_array($qui, ELUS, true) || !hash_equals(cleIcs($qui), (string)($_GET['k'] ?? ''))) { http_response_code(403); exit; }
  $du = lireDate((string)($_GET['du'] ?? '')) ?: date('Y-m-d', strtotime('-30 days'));
  $au = lireDate((string)($_GET['au'] ?? '')) ?: '2100-01-01';
  $p = presences(); $sortie = '';
  foreach (tousEvenements() as $e) {
    $st = $p[$e['id']][$qui] ?? '';
    if ($st === '' || $e['date'] < $du || $e['date'] > $au) { continue; }
    $sortie .= icsEvenement($e, $st === 'peut' ? '❔ ' : '');
  }
  $court = preg_replace('/ \(collaborateur\)$/', '', $qui);
  sortirIcs("Vivre Mieux · $court", $sortie, 'vivre-mieux.ics');
}

if (!codeOk()) { sortir(['erreur' => 'code'], 401); }


// ---------- Notifications : activation par l'élu, essai, envoi par Hugo ----------
if ($a === 'push_cle') { $v = vapid(); sortir($v ? ['cle' => $v['pub']] : ['erreur' => 'cle'], $v ? 200 : 500); }

if ($_SERVER['REQUEST_METHOD'] === 'POST' && in_array($a, ['push_abo', 'push_desabo', 'push_essai', 'push_envoi', 'notif_etat'], true)) {
  $d = json_decode(file_get_contents('php://input'), true); if (!is_array($d)) { sortir(['erreur' => 'format'], 400); }
  $ep = (string)($d['endpoint'] ?? '');
  if ($a === 'push_abo') {
    $nom = (string)($d['nom'] ?? ''); $p256 = (string)($d['p256dh'] ?? ''); $auth = (string)($d['auth'] ?? '');
    if (!in_array($nom, ELUS, true)) { sortir(['erreur' => 'nom'], 400); }
    if (!endpointAutorise($ep) || strlen((string)b64uDec($p256)) !== 65 || strlen((string)b64uDec($auth)) !== 16) { sortir(['erreur' => 'abonnement'], 400); }
    $app = mb_substr(preg_replace('/[^\p{L}\p{N} ._\/()·-]/u', '', (string)($d['appareil'] ?? '')), 0, 40);
    modifierAbonnements(function ($p) use ($ep, $nom, $p256, $auth, $app) {
      $p[cleAbo($ep)] = ['nom' => $nom, 'endpoint' => $ep, 'p256dh' => $p256, 'auth' => $auth, 'appareil' => $app, 'cree' => date('c')]; return $p;
    });
    journalPush("abonnement $nom ($app)");
    sortir(['ok' => true]);
  }
  if ($a === 'push_desabo') {
    modifierAbonnements(function ($p) use ($ep) { unset($p[cleAbo($ep)]); return $p; });
    sortir(['ok' => true]);
  }
  if ($a === 'push_essai') { // essai sur cet appareil seulement
    $ab = abonnements()[cleAbo($ep)] ?? null; if (!$ab) { sortir(['erreur' => 'inconnu'], 404); }
    $code = envoyerUnPush($ab, ['titre' => 'Vivre Mieux', 'texte' => 'Les notifications fonctionnent sur cet appareil 👍', 'url' => './', 'tag' => 'essai']);
    if ($code === 404 || $code === 410) { modifierAbonnements(function ($p) use ($ep) { unset($p[cleAbo($ep)]); return $p; }); }
    sortir(['ok' => $code >= 200 && $code < 300, 'code' => $code]);
  }
  if ($a === 'notif_etat') { // marquer comme lu, effacer un message ou tout effacer
    $nom = (string)($d['nom'] ?? ''); if (!in_array($nom, ELUS, true)) { sortir(['erreur' => 'nom'], 400); }
    $vu = (string)($d['vu'] ?? ''); $eff = array_filter((array)($d['effacer'] ?? []), function ($i) { return is_string($i) && preg_match('/^n[a-f0-9]{10}$/', $i); });
    $h = fopen("$DATA/notifs-etat.json", 'c+'); if (!$h) { sortir(['erreur' => 'ecriture'], 500); }
    flock($h, LOCK_EX); $p = json_decode(stream_get_contents($h), true); if (!is_array($p)) { $p = []; }
    $e = $p[$nom] ?? ['vu' => '', 'effaces' => []];
    if ($vu !== '' && preg_match('/^\d{4}-\d{2}-\d{2}T[\d:+-]+$/', $vu) && strtotime($vu) > strtotime($e['vu'] ?: '2000-01-01')) { $e['vu'] = $vu; }
    $garder = array_column(notifsRecentes(), 'id'); // on oublie les messages de plus de 60 jours
    $e['effaces'] = array_values(array_intersect(array_unique(array_merge($e['effaces'], $eff)), $garder));
    $p[$nom] = $e;
    ftruncate($h, 0); rewind($h); fwrite($h, json_encode($p, JSON_UNESCAPED_UNICODE)); fflush($h); flock($h, LOCK_UN); fclose($h);
    sortir(['ok' => true, 'notif_etat' => $p]);
  }
  if ($a === 'push_envoi') {
    $att = trim((string)((config() ?? [])['code_envoi'] ?? ''));
    if ($att === '' || !hash_equals($att, (string)($d['code'] ?? ''))) { sleep(1); sortir(['erreur' => 'code_envoi'], 403); }
    $noms = array_values(array_filter((array)($d['a'] ?? []), function ($n) { return $n === 'tous' || in_array($n, ELUS, true); }));
    $titre = champ($d, 'titre', 80); $texte = champ($d, 'texte', 300); $ev = (string)($d['ev'] ?? '');
    $lienN = champ($d, 'lien', 400); if (!preg_match('#^https?://#i', $lienN)) { $lienN = ''; }
    if (!preg_match('/^[a-z0-9]{0,40}$/', $ev)) { $ev = ''; }
    if (!$noms || ($titre === '' && $texte === '')) { sortir(['erreur' => 'champs'], 400); }
    if ($titre === '') { $titre = '💬 Message de Hugo'; } // un simple message, sans titre
    @set_time_limit(120);
    sortir(envoyerNotification($noms, $titre, $texte, $ev, $lienN));
  }
}

if ($_SERVER['REQUEST_METHOD'] === 'POST' && $a === 'ajout') {
  enregistrerAjout();
}

if ($_SERVER['REQUEST_METHOD'] === 'POST' && $a === 'suppr') {
  $id = (string)($_POST['id'] ?? ''); $nom = (string)($_POST['nom'] ?? '');
  if (!preg_match('/^u[a-f0-9]{10}$/', $id) || !in_array($nom, ELUS, true)) { sortir(['erreur' => 'id'], 400); }
  modifierAjouts(function ($p) use ($id) { return array_filter($p, function ($x) use ($id) { return $x['id'] !== $id; }); });
  @rename("$DATA/photos/$id.jpg", "$DATA/photos/supprime-$id.jpg"); // gardée de côté, au cas où
  @file_put_contents("$DATA/journal-ajouts.log", date('c') . "\tsuppr\t$id\t$nom\n", FILE_APPEND | LOCK_EX);
  sortir(['ok' => true]);
}

// Icône du média (favicon), récupérée une fois puis gardée 30 jours : a=logo&d=ladepeche.fr
if ($a === 'logo') {
  $d = strtolower(preg_replace('/^www\./', '', (string)($_GET['d'] ?? '')));
  if (!preg_match('/^[a-z0-9-]+(\.[a-z0-9-]+)+$/', $d) || strlen($d) > 80) { http_response_code(400); exit; }
  $dir = "$DATA/cache/logos2"; if (!is_dir($dir)) { @mkdir($dir, 0700, true); }
  $f = "$dir/$d.img";
  if (!is_file($f) || filemtime($f) < time() - 30 * 86400) {
    $img = null;
    // 1) icône déclarée par le site, 2) DuckDuckGo, 3) Google (qui renvoie parfois un globe générique)
    $page = telecharger("https://www.$d/") ?? telecharger("https://$d/");
    $cands = [];
    if ($page && preg_match_all('/<link[^>]+rel=["\'][^"\']*(?:apple-touch-icon|icon)[^"\']*["\'][^>]*>/i', $page, $m)) {
      foreach ($m[0] as $tag) { if (preg_match('/href=["\']([^"\']+)["\']/i', $tag, $h)) {
        $u = html_entity_decode($h[1]);
        if (strpos($u, '//') === 0) { $u = 'https:' . $u; } elseif (!preg_match('#^https?://#', $u)) { $u = "https://www.$d/" . ltrim($u, '/'); }
        $cands[] = $u; } }
      usort($cands, function ($x, $y) { return (stripos($y, 'apple-touch') !== false) <=> (stripos($x, 'apple-touch') !== false); });
    }
    $cands[] = "https://www.$d/favicon.ico";
    $cands[] = 'https://icons.duckduckgo.com/ip3/' . $d . '.ico';
    $cands[] = 'https://www.google.com/s2/favicons?sz=64&domain=' . rawurlencode($d);
    foreach ($cands as $u) {
      $x = telecharger($u);
      if ($x !== null && strlen($x) > 200 && stripos(substr($x, 0, 200), '<html') === false && stripos(substr($x, 0, 200), '<!doctype') === false) { $img = $x; break; }
    }
    if ($img !== null) { file_put_contents($f, $img, LOCK_EX); }
    elseif (!is_file($f)) { http_response_code(404); exit; }
  }
  $deb = file_get_contents($f, false, null, 0, 16);
  $mime = 'image/png';
  if (strpos($deb, "\xFF\xD8") === 0) { $mime = 'image/jpeg'; }
  elseif (strpos($deb, "\x00\x00\x01\x00") === 0) { $mime = 'image/x-icon'; }
  elseif (strpos($deb, 'GIF8') === 0) { $mime = 'image/gif'; }
  elseif (strpos($deb, 'RIFF') === 0) { $mime = 'image/webp'; }
  elseif (stripos($deb, '<svg') !== false || stripos($deb, '<?xml') !== false) { $mime = 'image/svg+xml'; }
  header('Content-Type: ' . $mime); header('Cache-Control: public, max-age=604800');
  readfile($f); exit;
}

if ($a === 'ics') {
  $id = (string)($_GET['id'] ?? '');
  foreach (tousEvenements() as $e) {
    if ($e['id'] === $id) { sortirIcs('Vivre Mieux', icsEvenement($e), 'rendez-vous.ics'); }
  }
  http_response_code(404); exit;
}

if ($a === 'photo') {
  $id = (string)($_GET['id'] ?? '');
  $f = "$DATA/photos/$id.jpg";
  if (!preg_match('/^u[a-f0-9]{10}$/', $id) || !is_file($f)) { http_response_code(404); exit; }
  header('Content-Type: image/jpeg');
  header('Cache-Control: private, max-age=86400');
  readfile($f);
  exit;
}

if ($_SERVER['REQUEST_METHOD'] === 'POST' && $a === 'pres') {
  $id = (string)($_POST['id'] ?? '');
  $nom = (string)($_POST['nom'] ?? '');
  $statut = (string)($_POST['statut'] ?? '');
  if (!preg_match('/^[a-z0-9]{3,40}$/', $id)) { sortir(['erreur' => 'id'], 400); }
  if (!in_array($nom, ELUS, true)) { sortir(['erreur' => 'nom'], 400); }
  if (!in_array($statut, ['present', 'peut', ''], true)) { sortir(['erreur' => 'statut'], 400); }
  sortirPuisGoogle(['ok' => true, 'presences' => enregistrerPresence($id, $nom, $statut)], $id);
}

if ($a === 'pres') {
  $qui = (string)($_GET['nom'] ?? '');
  sortir(['presences' => presences(), 'notifs' => notifsRecentes(), 'notif_etat' => notifEtat(), 'masques' => array_keys(masques()), 'corrections_v' => versionCorrections(),
    'chat_nonlus' => in_array($qui, ELUS, true) ? chatNonLus($qui) : 0]);
}

// Messagerie : lire une conversation, envoyer, marquer comme lu
if ($a === 'chat' || $a === 'chat_envoi' || $a === 'chat_lu' || $a === 'chat_photo') {
  $d = $_SERVER['REQUEST_METHOD'] === 'POST' ? (json_decode(file_get_contents('php://input'), true) ?: []) : $_GET;
  $moi = (string)($d['nom'] ?? ''); $H = hugo();
  if (!in_array($moi, ELUS, true) || $H === '') { sortir(['erreur' => 'nom'], 400); }
  $estHugo = $moi === $H;
  if ($estHugo && !codeHugoOk($d['code'] ?? '')) { sleep(1); sortir(['erreur' => 'code'], 403); }
  $avec = (string)($d['avec'] ?? ''); // conversations à deux : chacun·e peut écrire à n'importe quel membre du groupe
  if ($avec !== '' && (!in_array($avec, ELUS, true) || $avec === $moi)) { sortir(['erreur' => 'avec'], 400); }
  if ($a === 'chat_photo') { // photo d'un message : seulement pour les deux personnes de la conversation
    $id = (string)($d['id'] ?? ''); if (!preg_match('/^c[a-f0-9]{10}$/', $id)) { http_response_code(400); exit; }
    foreach (messagesChat() as $x) {
      if ($x['id'] === $id && !empty($x['photo']) && ($x['de'] === $moi || $x['a'] === $moi)) {
        $f = "$DATA/chat-photos/$id.jpg"; if (!is_file($f)) { break; }
        header('Content-Type: image/jpeg'); header('Cache-Control: private, max-age=86400'); readfile($f); exit;
      }
    }
    http_response_code(404); exit;
  }
  if ($a === 'chat_envoi') {
    $texte = trim(mb_substr(preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F]/u', '', (string)($d['texte'] ?? '')), 0, 1000));
    $photo = (string)($d['photo'] ?? ''); $bin = null;
    if ($photo !== '') {
      $bin = base64_decode(preg_replace('#^data:image/jpeg;base64,#', '', $photo), true);
      $info = $bin !== false ? @getimagesizefromstring($bin) : false;
      if ($bin === false || strlen($bin) > 5000000 || !$info || $info[2] !== IMAGETYPE_JPEG) { sortir(['erreur' => 'photo'], 400); }
    }
    if (($texte === '' && $bin === null) || $avec === '') { sortir(['erreur' => 'texte'], 400); }
    $msg = ['id' => 'c' . bin2hex(random_bytes(5)), 'de' => $moi, 'a' => $avec, 'texte' => $texte, 'le' => date('c'), 'lu' => false];
    if ($bin !== null) {
      if (!is_dir("$DATA/chat-photos")) { @mkdir("$DATA/chat-photos", 0700, true); }
      file_put_contents("$DATA/chat-photos/{$msg['id']}.jpg", $bin, LOCK_EX); $msg['photo'] = true;
    }
    modifierChat(function ($m) use ($msg) { $m[] = $msg; return $m; });
    @file_put_contents("$DATA/journal-chat.log", date('c') . "\t$moi → $avec\t" . mb_strlen($texte) . " car.\n", FILE_APPEND | LOCK_EX);
    // notification (téléphone + cloche) pour la personne qui reçoit, sans faire attendre l'envoi
    ignore_user_abort(true);
    echo json_encode(['ok' => true, 'message' => $msg], JSON_UNESCAPED_UNICODE);
    if (function_exists('fastcgi_finish_request')) { fastcgi_finish_request(); } else { @ob_flush(); flush(); }
    $court = trim(preg_replace('/\s*\(.*\)$/', '', $moi));
    try { envoyerNotification([$avec], '💬 ' . $court, $texte !== '' ? mb_substr($texte, 0, 200) : '📷 Photo', '', '', $moi); } catch (Throwable $t) { journalPush('chat ' . $t->getMessage()); }
    exit;
  }
  if ($a === 'chat_lu') {
    modifierChat(function ($m) use ($moi, $avec) { foreach ($m as &$x) { if ($x['a'] === $moi && ($avec === '' || $x['de'] === $avec)) { $x['lu'] = true; } } return $m; });
    sortir(['ok' => true]);
  }
  // lecture
  $tout = messagesChat();
  if ($avec === '') { // liste de MES conversations (avec chaque membre du groupe)
    $conv = [];
    $ordre = array_merge($H !== $moi ? [$H] : [], array_values(array_filter(ELUS, function ($n) use ($H) { return $n !== $H; }))); // Hugo en premier
    foreach ($ordre as $n) { if ($n !== $moi) { $conv[$n] = ['nom' => $n, 'dernier' => null, 'nonlus' => 0]; } }
    foreach ($tout as $x) {
      $autre = $x['de'] === $moi ? $x['a'] : ($x['a'] === $moi ? $x['de'] : ''); if (!isset($conv[$autre])) { continue; }
      $conv[$autre]['dernier'] = $x; if ($x['a'] === $moi && empty($x['lu'])) { $conv[$autre]['nonlus']++; }
    }
    $l = array_values($conv);
    usort($l, function ($p, $q) { return strcmp($q['dernier']['le'] ?? '', $p['dernier']['le'] ?? ''); });
    sortir(['conversations' => $l]);
  }
  sortir(['messages' => array_values(array_filter($tout, function ($x) use ($moi, $avec) {
    return ($x['de'] === $moi && $x['a'] === $avec) || ($x['de'] === $avec && $x['a'] === $moi); }))]);
}

// Supprimer (masquer) ou rétablir un événement : réservé à Hugo (code d'envoi)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && $a === 'masquer') {
  $att = trim((string)((config() ?? [])['code_envoi'] ?? ''));
  if ($att === '' || !hash_equals($att, (string)($_POST['code'] ?? ''))) { sleep(1); sortir(['erreur' => 'code'], 403); }
  $id = (string)($_POST['id'] ?? ''); $retablir = ($_POST['retablir'] ?? '') === '1';
  if (!preg_match('/^[a-z0-9]{1,40}$/', $id)) { sortir(['erreur' => 'id'], 400); }
  $h = fopen("$DATA/masques.json", 'c+'); if (!$h) { sortir(['erreur' => 'ecriture'], 500); }
  flock($h, LOCK_EX); $m = json_decode(stream_get_contents($h), true); if (!is_array($m)) { $m = []; }
  if ($retablir) { unset($m[$id]); } else { $m[$id] = ['le' => date('c'), 'titre' => mb_substr((string)($_POST['titre'] ?? ''), 0, 160), 'date' => lireDate((string)($_POST['date'] ?? ''))]; }
  ftruncate($h, 0); rewind($h); fwrite($h, json_encode($m, JSON_UNESCAPED_UNICODE)); fflush($h); flock($h, LOCK_UN); fclose($h);
  @file_put_contents("$DATA/journal-ajouts.log", date('c') . "\t" . ($retablir ? 'retabli' : 'masque') . "\t$id\n", FILE_APPEND | LOCK_EX);
  sortir(['ok' => true, 'masques' => array_keys($m)]);
}

// Modifier n'importe quel événement (horaire, titre, lieu, détails…) ou revenir à l'original : réservé à Hugo (code d'envoi)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && $a === 'corriger') {
  $d = json_decode(file_get_contents('php://input'), true); if (!is_array($d)) { sortir(['erreur' => 'format'], 400); }
  if (!codeHugoOk($d['code'] ?? '')) { sleep(1); sortir(['erreur' => 'code'], 403); }
  $id = (string)($d['id'] ?? '');
  if (!preg_match('/^[a-z0-9]{1,40}$/', $id) || strpos($id, 'u') === 0) { sortir(['erreur' => 'id'], 400); } // les rendez-vous ajoutés (u…) passent par a=ajout
  $annuler = ($d['annuler'] ?? '') === '1';
  $avant = null; foreach (tousEvenements() as $x) { if ($x['id'] === $id) { $avant = $x; break; } }
  if (!$annuler) {
    $c = [
      'titre' => champ($d, 'titre', 160), 'date' => lireDate(champ($d, 'date', 10)), 'heure' => lireHeure(champ($d, 'heure', 5)),
      'lieu' => champ($d, 'lieu', 200), 'quartier' => champ($d, 'quartier', 80), 'lien' => champ($d, 'lien', 400),
      'details' => champ($d, 'details', 1500), 'type' => champ($d, 'type', 40),
    ];
    if ($c['date'] === '' || $c['titre'] === '') { sortir(['erreur' => 'champs'], 400); }
    if ($c['lien'] !== '' && !preg_match('#^https?://#i', $c['lien'])) { $c['lien'] = ''; }
    if ($c['type'] === '') { $c['type'] = 'Autre'; }
    $fin = lireDate(champ($d, 'date_fin', 10)); $c['date_fin'] = ($fin !== '' && $fin > $c['date']) ? $fin : '';
    $c['important'] = (($d['important'] ?? '') === 'oui') ? 'oui' : '';
    $coul = strtolower((string)($d['couleur'] ?? '')); $c['couleur'] = isset(COULEURS_AJOUT[$coul]) ? $coul : '';
    if (!empty($avant['gid'])) { $c['gid'] = $avant['gid']; }
    $c['le'] = date('c');
  }
  $h = fopen("$DATA/corrections.json", 'c+'); if (!$h) { sortir(['erreur' => 'ecriture'], 500); }
  flock($h, LOCK_EX); $p = json_decode(stream_get_contents($h), true); if (!is_array($p)) { $p = []; }
  $orig = $p[$id]['orig'] ?? null;
  if ($orig === null && $avant) { $orig = []; foreach (CHAMPS_CORRECTION as $k) { $orig[$k] = $avant[$k] ?? ''; } } // version d'origine, gardée pour « revenir à l'original »
  if ($annuler) { unset($p[$id]); } else { $c['orig'] = $orig; $p[$id] = $c; }
  ftruncate($h, 0); rewind($h); fwrite($h, json_encode($p, JSON_UNESCAPED_UNICODE)); fflush($h); flock($h, LOCK_UN); fclose($h);
  @file_put_contents("$DATA/journal-ajouts.log", date('c') . "\t" . ($annuler ? 'original' : 'corrige') . "\t$id\t"
    . ($avant ? "{$avant['date']} " . ($avant['heure'] ?? '') . " {$avant['titre']}" : '?') . ($annuler ? '' : "\t→ {$c['date']} {$c['heure']} {$c['titre']}") . "\n", FILE_APPEND | LOCK_EX);
  $forcer = ($annuler && $orig) ? array_merge($orig, ['id' => $id, 'gid' => $avant['gid'] ?? '']) : null;
  sortirPuisGoogle(['ok' => true], $id, '', true, $forcer);
}

// ---------- Sondages de date (réponses des élus) ----------
function sondages() {
  global $DATA; $f = "$DATA/sondages.json";
  if (!is_file($f)) { return []; }
  $p = json_decode(file_get_contents($f), true); return is_array($p) ? $p : [];
}
if ($_SERVER['REQUEST_METHOD'] === 'POST' && $a === 'vote') {
  $sid = (string)($_POST['s'] ?? ''); $cr = (string)($_POST['cr'] ?? ''); $nom = (string)($_POST['nom'] ?? ''); $rep = (string)($_POST['rep'] ?? '');
  if (!preg_match('/^[a-z0-9-]{2,40}$/', $sid) || !preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/', $cr)) { sortir(['erreur' => 'id'], 400); }
  if (!in_array($nom, ELUS, true)) { sortir(['erreur' => 'nom'], 400); }
  if (!in_array($rep, ['oui', 'sib', 'non', ''], true)) { sortir(['erreur' => 'rep'], 400); }
  $h = fopen("$DATA/sondages.json", 'c+'); if (!$h) { sortir(['erreur' => 'ecriture'], 500); }
  flock($h, LOCK_EX);
  $p = json_decode(stream_get_contents($h), true); if (!is_array($p)) { $p = []; }
  if ($rep === '') { unset($p[$sid][$cr][$nom]); } else { $p[$sid][$cr][$nom] = $rep; }
  ftruncate($h, 0); rewind($h); fwrite($h, json_encode($p, JSON_UNESCAPED_UNICODE)); fflush($h); flock($h, LOCK_UN); fclose($h);
  @file_put_contents("$DATA/journal-sondages.log", date('c') . "\t$sid\t$cr\t$nom\t$rep\n", FILE_APPEND | LOCK_EX);
  sortir(['ok' => true, 'sondages' => $p]);
}

if ($a === 'presse' && !empty((config() ?? [])['presse_ia'])) { // désactivé : la recherche Google via Gemini n'est pas gratuite
  $q = trim((string)($_GET['q'] ?? ''));
  if (!preg_match("/^[\\p{L}0-9 '’·.,\\-]{2,80}$/u", $q)) { sortir(['erreur' => 'quartier'], 400); }
  sortir(recherchePresse($q));
}

if ($a === 'data') {
  $d = donnees();
  if (!empty($d['evenements']) || isset($d['maj'])) { $d['evenements'] = listeEvenements($d); }
  $d['masques'] = array_keys(masques());
  $d['corrections_v'] = versionCorrections();
  $d['presences'] = presences();
  $d['sondages'] = sondages();
  $d['ajout_actif'] = true; // ajout ouvert à tous ; le code d'accès, s'il est mis en place, protégera toute la plateforme
  $d['elus'] = ELUS;
  $d['cles_agenda'] = array_combine(ELUS, array_map('cleIcs', ELUS));
  // notifications : historique des 60 derniers jours et nombre d'appareils abonnés par personne
  $d['notifs'] = notifsRecentes(); $d['notif_etat'] = notifEtat();
  $abos = []; foreach (abonnements() as $ab) { $abos[$ab['nom']] = ($abos[$ab['nom']] ?? 0) + 1; }
  $d['abonnes'] = $abos;
  $d['envoi_actif'] = trim((string)((config() ?? [])['code_envoi'] ?? '')) !== '';
  sortir($d);
}

sortir(['erreur' => 'action'], 400);
