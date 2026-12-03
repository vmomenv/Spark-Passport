<?php

// Router for PHP's built-in server. Flarum's public/index.php expects to run
// with the public directory as its working directory.
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);

if ($path !== '/' && is_file(__DIR__.'/public'.$path)) {
    return false;
}

chdir(__DIR__.'/public');
require __DIR__.'/public/index.php';
