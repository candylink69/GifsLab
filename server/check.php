<?php
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');
header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

$roots = [];
if (!empty($_SERVER['EXTERNAL_STORAGE'])) $roots[] = rtrim($_SERVER['EXTERNAL_STORAGE'], '/') . '/Movies/GifsLab';
$roots[] = '/storage/emulated/0/Movies/GifsLab';
if (!empty($_SERVER['DOCUMENT_ROOT'])) $roots[] = rtrim($_SERVER['DOCUMENT_ROOT'], '/') . '/Movies/GifsLab';
$roots[] = dirname(__DIR__) . '/Movies/GifsLab';
$roots[] = __DIR__ . '/storage';

$status = [];
$anyWritable = false;
foreach ($roots as $r) {
    if (!is_dir($r)) @mkdir($r, 0775, true);
    $w = is_dir($r) && is_writable($r);
    if ($w) $anyWritable = true;
    $status[] = ['path' => $r, 'exists' => is_dir($r), 'writable' => $w];
}

echo json_encode([
    'ok' => true,
    'app' => 'GifsLab',
    'version' => '2.0.0',
    'php' => PHP_VERSION,
    'galleryFolder' => 'Movies/GifsLab',
    'writable' => $anyWritable,
    'candidates' => $status,
    'capabilities' => [
        'gifSave' => $anyWritable,
        'videoSave' => $anyWritable,
        'customFolder' => true
    ],
    'timestamp' => time()
]);
