library rapier_jxl;

import 'dart:async';
import 'dart:convert';
import 'dart:io' show Directory, File, Platform;
import 'dart:math' show min;
import 'dart:typed_data';

import 'package:flutter/services.dart' show MethodChannel, PlatformException, rootBundle;
import 'package:flutter_inappwebview/flutter_inappwebview.dart';

import 'src/bridge.dart';

class JXLException implements Exception {
  const JXLException(this.code, this.message);
  final String code;
  final String message;
  @override
  String toString() => '$code: $message';
}

class JXLCanceledException implements Exception {
  const JXLCanceledException();
  @override
  String toString() => 'JXL_CANCELED: The call was canceled.';
}

class JXLCancel {
  final List<void Function()> _listeners = [];
  bool _canceled = false;
  bool get isCanceled => _canceled;
  void cancel() {
    if (_canceled) return;
    _canceled = true;
    for (final listener in List.of(_listeners)) { listener(); }
  }
}

typedef AssetReader = Future<Uint8List?> Function(String path);

class JXLCodec {
  JXLCodec({AssetReader? readAsset, Duration readyTimeout = const Duration(seconds: 15)})
      : _readyTimeout = readyTimeout,
        _read = readAsset ?? ((path) async {
          try {
            return (await rootBundle.load('packages/rapier_jxl/assets/web/$path')).buffer.asUint8List();
          } catch (_) {
            return null;
          }
        });

  final AssetReader _read;
  final Duration _readyTimeout;
  Bridge? _bridge;
  HeadlessInAppWebView? _web;
  Completer<void>? _ready;
  Timer? _readyTimer;
  _Active? _active;
  Future<void> _tail = Future.value();

  static void Function(String stage)? trace;

  void Function(String id)? onStart;

  int get heldBytes => (_bridge?.inputs.values.fold<int>(0, (n, b) => n + b.length) ?? 0) +
      (_bridge?.outputs.values.fold<int>(0, (n, b) => n + b.length) ?? 0);

  void serve(String path, Uint8List bytes) => _bridge!.served[path] = bytes;

  Future<void> warmUp() => _turn(() => _start());

  Future<Uint8List> encode(Uint8List image, {double quality = 80, int effort = 3, JXLCancel? cancel}) =>
      _run('encode', image, _mime(image), quality: quality, effort: effort, cancel: cancel);

  Future<Uint8List> encodeExact(Uint8List image, {int effort = 3, JXLCancel? cancel}) =>
      _run('encodeExact', image, _mime(image), effort: effort, cancel: cancel);

  Future<Uint8List> recompress(Uint8List jpeg, {int effort = 3, JXLCancel? cancel}) =>
      _run('recompress', jpeg, 'image/jpeg', effort: effort, cancel: cancel);

  Future<Uint8List> restore(Uint8List jxl, {JXLCancel? cancel}) => _run('restore', jxl, 'image/jxl', cancel: cancel);

  Future<Uint8List> animateVideo(Uint8List video, {required String type, double quality = 80, int effort = 3,
          void Function(double)? onProgress, JXLCancel? cancel}) =>
      Platform.isIOS
          ? _run('animate', Uint8List(0), 'video/frames', quality: quality, effort: effort, progress: onProgress, cancel: cancel,
              frames: (id, report) => _readFrames(id, video, type, report, cancel))
          : _run('animate', video, type, quality: quality, effort: effort, progress: onProgress, cancel: cancel);

  Future<Uint8List> animateGif(Uint8List gif, {double quality = 80, int effort = 3,
          void Function(double)? onProgress, JXLCancel? cancel}) =>
      _run('animate', gif, 'image/gif', quality: quality, effort: effort, progress: onProgress, cancel: cancel);

  Future<void> dispose() async {
    _readyTimer?.cancel();
    _readyTimer = null;
    final web = _web, bridge = _bridge;
    _web = null;
    _bridge = null;
    await web?.dispose();
    await bridge?.stop();
  }

  Future<dynamic> callPage(String body, {Uint8List? input}) => _turn(() async {
        await _start();
        if (input != null) _bridge!.inputs['readback'] = input;
        final result = await _web!.webViewController!.callAsyncJavaScript(functionBody: body);
        _bridge?.inputs.remove('readback');
        if (result?.error != null) throw JXLException('JXL_PAGE', result!.error!);
        return result?.value;
      });


  Future<T> _turn<T>(Future<T> Function() body) {
    final done = Completer<T>();
    final previous = _tail;
    _tail = done.future.then((_) {}, onError: (_) {});
    previous.then((_) async {
      try { done.complete(await body()); } catch (error, stack) { done.completeError(error, stack); }
    });
    return done.future;
  }

  Future<Uint8List> _run(String op, Uint8List input, String mime, {double quality = 80, int effort = 3,
          void Function(double)? progress, JXLCancel? cancel, Future<double> Function(String id, void Function(double)? report)? frames}) =>
      _turn(() async {
        if (cancel?.isCanceled ?? false) throw const JXLCanceledException();
        await _start();
        if (cancel?.isCanceled ?? false) throw const JXLCanceledException();
        final id = '${DateTime.now().microsecondsSinceEpoch}-${identityHashCode(input)}';
        final bridge = _bridge!;
        if (frames == null) bridge.inputs[id] = input;
        final done = Completer<void>();
        _active = _Active(id, done, frames == null || progress == null ? progress : (fraction) => progress(0.5 + fraction / 2));
        void stop() => _web?.webViewController?.evaluateJavascript(source: 'rapier.cancel(${jsonEncode(id)})');
        try {
          final end = frames == null ? null : await frames(id, progress);
          if (cancel?.isCanceled ?? false) throw const JXLCanceledException();
          cancel?._listeners.add(stop);
          final job = jsonEncode({'op': op, 'id': id, 'mime': mime, 'quality': quality, 'effort': effort, if (end != null) 'end': end});
          await _web!.webViewController!.evaluateJavascript(source: 'rapier.run($job)');
          await done.future;
          final output = bridge.outputs['$id/result'];
          if (output == null) throw const JXLException('JXL_BRIDGE', 'The worker finished without a result.');
          return output;
        } on JXLException catch (error) {
          if (error.code == 'JXL_CANCELED') throw const JXLCanceledException();
          rethrow;
        } finally {
          cancel?._listeners.remove(stop);
          if (_active?.id == id) _active = null;
          bridge.inputs.remove(id);
          bridge.outputs.remove('$id/result');
        }
      });

  static const _video = MethodChannel('app.rapier.jxl/video');
  static const _partBytes = 16 << 20;

  Future<double> _readFrames(String id, Uint8List video, String type, void Function(double)? report, JXLCancel? cancel) async {
    final bridge = _bridge!, web = _web!.webViewController!;
    JXLException stopped() => const JXLException('JXL_BRIDGE', "The page's process stopped; the next call starts a new page.");
    final folder = await Directory.systemTemp.createTemp('rapier_jxl');
    var part = 0, frames = 0, held = 0;
    try {
      final file = File('${folder.path}/clip.${type == 'video/quicktime' ? 'mov' : type == 'video/x-m4v' ? 'm4v' : 'mp4'}');
      await file.writeAsBytes(video, flush: true);
      final clip = (await _video.invokeMapMethod<String, dynamic>('open', {'id': id, 'path': file.path}))!;
      final duration = (clip['duration'] as num).toDouble(), budget = (clip['memory'] as int) ~/ 8;
      while (true) {
        if (cancel?.isCanceled ?? false) throw const JXLCanceledException();
        final batch = await _video.invokeMapMethod<String, dynamic>('read', {'id': id, 'bytes': _partBytes});
        if (cancel?.isCanceled ?? false) throw const JXLCanceledException();
        if (!identical(_bridge, bridge)) throw stopped();
        if (batch == null) break;
        final data = batch['data'] as Uint8List, times = (batch['times'] as List).map((t) => (t as num).toDouble()).toList();
        final width = batch['width'] as int, height = batch['height'] as int;
        frames += times.length;
        held += data.length;
        if (held > budget) {
          throw JXLException('JXL_MEMORY', 'Video is too long for this device\'s memory at $width x $height ($frames frames read); shorten or shrink the clip.');
        }
        bridge.inputs['$id.$part'] = data;
        try {
          final result = await web.callAsyncJavaScript(functionBody: 'await rapier.frames(job); return true;',
              arguments: {'job': {'id': id, 'part': part, 'width': width, 'height': height, 'times': times}});
          if (result?.error != null) throw JXLException('JXL_BRIDGE', 'The page did not take the frames: ${result!.error}');
        } catch (error) {
          if (!identical(_bridge, bridge)) throw stopped();
          rethrow;
        } finally {
          bridge.inputs.remove('$id.$part');
        }
        part++;
        if (duration > 0 && duration.isFinite) report?.call(min(1.0, times.last / duration) / 2);
      }
      if (frames == 0) throw const JXLException('JXL_INPUT', 'Video has no frames.');
      return (await _video.invokeMethod<num>('end', {'id': id}))!.toDouble();
    } catch (error) {
      if (identical(_bridge, bridge)) web.evaluateJavascript(source: 'rapier.drop(${jsonEncode(id)})');
      if (error is PlatformException) throw JXLException(error.code, error.message ?? '');
      rethrow;
    } finally {
      try { await _video.invokeMethod('close', {'id': id}); } catch (_) {}
      try { await folder.delete(recursive: true); } catch (_) {}
    }
  }


  Future<void> _start() async {
    if (_ready != null) return _ready!.future;
    final ready = _ready = Completer<void>();
    try {
      final rawHeaders = await _read('headers.json');
      if (rawHeaders == null) throw const JXLException('JXL_BRIDGE', 'headers.json could not be read.');
      final Map<String, String> headers;
      try {
        headers = (jsonDecode(utf8.decode(rawHeaders)) as Map).cast<String, String>();
      } catch (error) {
        throw JXLException('JXL_BRIDGE', 'headers.json could not be read: $error');
      }
      final rawPage = await _read('encoder.html');
      if (rawPage == null) throw const JXLException('JXL_BRIDGE', 'encoder.html could not be read.');
      final bridge = _bridge = Bridge(read: _read, headers: headers, onMessage: _receive)..served['encoder.html'] = rawPage;
      await bridge.start();
      trace?.call('page: server on ${bridge.origin.port}');
      final web = _web = HeadlessInAppWebView(
        initialUrlRequest: URLRequest(url: WebUri.uri(bridge.origin)),
        onLoadStop: (_, __) => trace?.call('page: loaded'),
        onConsoleMessage: (_, message) => trace?.call('page console: ${message.message}'),
        onReceivedError: (_, request, error) {
          trace?.call('page: ${request.url} failed: ${error.description}');
          if (request.isForMainFrame == true) _teardown(JXLException('JXL_BRIDGE', 'encoder.html did not load: ${error.description}'));
        },
        onWebContentProcessDidTerminate: (_) {
          trace?.call('page: its process stopped');
          _teardown(const JXLException('JXL_BRIDGE', "The page's process stopped; the next call starts a new page."));
        },
        initialSettings: InAppWebViewSettings(
            mediaPlaybackRequiresUserGesture: false, allowsInlineMediaPlayback: true, isInspectable: false,
            allowFileAccess: false, allowContentAccess: false, allowFileAccessFromFileURLs: false, allowUniversalAccessFromFileURLs: false),
      );
      await web.run();
      _readyTimer = Timer(_readyTimeout, () {
        if (identical(_ready, ready) && !ready.isCompleted) {
          _teardown(const JXLException('JXL_BRIDGE', 'encoder.html did not become ready.'));
        }
      });
      trace?.call('page: running, waiting for ready');
    } catch (error) {
      _teardown(error is JXLException ? error : JXLException('JXL_BRIDGE', '$error'));
    }
    return ready.future;
  }

  void _receive(Map<String, dynamic> message) {
    final id = message['id'];
    switch (message['type']) {
      case 'ready':
        _readyTimer?.cancel();
        _readyTimer = null;
        trace?.call('page: ready');
        if (_ready != null && !_ready!.isCompleted) _ready!.complete();
      case 'started':
        if (id is String) onStart?.call(id);
      case 'progress':
        if (id == _active?.id && message['fraction'] is num) _active?.progress?.call((message['fraction'] as num).toDouble());
      case 'done':
        if (id == _active?.id) { _active!.done.complete(); _active = null; }
      case 'error':
        final error = JXLException(message['code'] as String? ?? 'JXL_MESSAGE', message['message'] as String? ?? '');
        if (id is String && id == _active?.id) {
          _active!.done.completeError(error);
          _active = null;
        } else {
          _teardown(error);
        }
    }
  }

  void _teardown(JXLException error) {
    _readyTimer?.cancel();
    _readyTimer = null;
    final ready = _ready, active = _active;
    _ready = null;
    _active = null;
    unawaited(dispose());
    if (ready != null && !ready.isCompleted) ready.completeError(error);
    if (active != null && !active.done.isCompleted) active.done.completeError(error);
  }

  static String _mime(Uint8List data) {
    bool starts(List<int> head, [int at = 0]) {
      if (data.length < at + head.length) return false;
      for (var i = 0; i < head.length; i++) { if (data[at + i] != head[i]) return false; }
      return true;
    }
    return starts([0x89, 0x50, 0x4E, 0x47]) ? 'image/png'
        : starts([0xFF, 0xD8]) ? 'image/jpeg'
        : starts('GIF8'.codeUnits) ? 'image/gif'
        : starts('RIFF'.codeUnits) && starts('WEBP'.codeUnits, 8) ? 'image/webp'
        : 'application/octet-stream';
  }
}

class _Active {
  _Active(this.id, this.done, this.progress);
  final String id;
  final Completer<void> done;
  final void Function(double)? progress;
}
