<?php
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, X-Gifslab-Folder, X-Gifslab-Name');
header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['ok' => false, 'error' => 'Method not allowed']);
    exit;
}

function sanitize_segment($s) {
    $s = str_replace('\\', '/', (string)$s);
    $s = preg_replace('/[^a-zA-Z0-9 _\-\.\/]/u', '_', $s);
    $s = preg_replace('#/+#', '/', $s);
    $s = str_replace(['..', './', '/.'], '', $s);
    $s = trim($s, '/');
    return $s;
}

$rawFolder = isset($_GET['folder']) ? $_GET['folder'] : (isset($_SERVER['HTTP_X_GIFSLAB_FOLDER']) ? $_SERVER['HTTP_X_GIFSLAB_FOLDER'] : '');
$rawName   = isset($_GET['name'])   ? $_GET['name']   : (isset($_SERVER['HTTP_X_GIFSLAB_NAME'])   ? $_SERVER['HTTP_X_GIFSLAB_NAME']   : '');

$defaultFolder = 'Movies/GifsLab';
$folder = sanitize_segment($rawFolder);
if ($folder === '') $folder = $defaultFolder;

$name = sanitize_segment(basename((string)$rawName));
if ($name === '') $name = 'gifslab_' . date('Ymd_His') . '.gif';

// Enforce allowed extensions
$ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
$allowed = ['gif', 'mp4', 'webm', 'png', 'jpg', 'jpeg'];
if (!in_array($ext, $allowed, true)) {
    $name .= '.gif';
    $ext = 'gif';
}

$input = file_get_contents('php://input');
if ($input === false || strlen($input) === 0) {
    http_response_code(400);
    echo json_encode(['ok' => false, 'error' => 'Empty upload body']);
    exit;
}

$candidateBases = [];
if (!empty($_SERVER['EXTERNAL_STORAGE'])) $candidateBases[] = rtrim($_SERVER['EXTERNAL_STORAGE'], '/');
$candidateBases[] = '/storage/emulated/0';
if (!empty($_SERVER['DOCUMENT_ROOT'])) $candidateBases[] = rtrim($_SERVER['DOCUMENT_ROOT'], '/');
$candidateBases[] = dirname(__DIR__);
$candidateBases[] = __DIR__ . '/storage';

$writtenPath = null;
$errors = [];

foreach ($candidateBases as $base) {
    $targetDir = rtrim($base, '/') . '/' . $folder;
    if (!is_dir($targetDir)) {
        @mkdir($targetDir, 0775, true);
    }
    if (!is_dir($targetDir) || !is_writable($targetDir)) {
        $errors[] = "Not writable: $targetDir";
        continue;
    }
    $finalName = $name;
    $targetFile = $targetDir . '/' . $finalName;
    $i = 1;
    while (file_exists($targetFile) && $i < 1000) {
        $finalName = pathinfo($name, PATHINFO_FILENAME) . '_' . $i . '.' . $ext;
        $targetFile = $targetDir . '/' . $finalName;
        $i++;
    }
    $bytes = @file_put_contents($targetFile, $input);
    if ($bytes !== false) {
        $writtenPath = $folder . '/' . $finalName;
        echo json_encode([
            'ok' => true,
            'app' => 'GifsLab',
            'path' => $writtenPath,
            'absolute' => $targetFile,
            'folder' => $folder,
            'name' => $finalName,
            'size' => $bytes,
            'mime' => $_SERVER['CONTENT_TYPE'] ?? 'application/octet-stream',
            'timestamp' => time()
        ]);
        exit;
    } else {
        $errors[] = "Write failed: $targetFile";
    }
}

http_response_code(500);
echo json_encode([
    'ok' => false,
    'error' => 'Unable to write file in any candidate directory',
    'details' => $errors
]);
