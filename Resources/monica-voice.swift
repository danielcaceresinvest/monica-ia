// monica-voice: persistent speech daemon for VOLM Voice.
//
// Mónica's own voice is a blend of the Supertonic 3 voices, run by sherpa-onnx on this Mac. The first time,
// both are downloaded into the models folder; meanwhile, or if that fails, she speaks with a Siri voice.
//
// Runs under the Apple-signed `swift` interpreter because only Apple-signed processes can see the
// Siri voices; a binary we compile ourselves falls back to the robotic compact voices.
//
//   swift -I <folder of module.modulemap> monica-voice.swift <models folder> <Siri voice> [--siri]
//
// --siri: always the Siri voice; nothing is downloaded.
//
// stdin  (one JSON object per line): {"cmd":"speak","id":1,"text":"…","spoken":"…","voice":0} | {"cmd":"stop"}
//                                    "spoken" is the text with its figures written out, for Mónica's own voice,
//                                    and "voice" which of hers: 0, the usual; 1, «la paisa».
// stdout (one JSON object per line): {"ev":"ready","voice":"…"} | {"ev":"pcm","id":1,"sr":44100,"data":"<base64 Float32 mono>"}
//                                    {"ev":"end","id":1} | {"ev":"warn","msg":"…"} | {"ev":"progress","value":0.4}
import AVFoundation
import CryptoKit
import Foundation
import SherpaTTS

setvbuf(stdout, nil, _IOLBF, 0)

func argument(_ index: Int, _ fallback: String) -> String {
    CommandLine.arguments.count > index ? CommandLine.arguments[index] : fallback
}

let models = URL(fileURLWithPath: argument(1, NSTemporaryDirectory()), isDirectory: true)
let siriVoice = argument(2, "com.apple.siri.natural.Luisa")
let onlySiri = CommandLine.arguments.contains("--siri")

let outputLock = NSLock()
func emit(_ object: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: object), let line = String(data: data, encoding: .utf8) else { return }
    outputLock.lock()
    print(line)
    fflush(stdout)
    outputLock.unlock()
}

func emitPCM(_ id: Int, _ samples: UnsafeBufferPointer<Float>, rate: Double) {
    emit(["ev": "pcm", "id": id, "sr": rate, "data": Data(buffer: samples).base64EncodedString()])
}

// MARK: - Mónica's own voice

struct Failure: Error, CustomStringConvertible {
    let description: String
    init(_ description: String) { self.description = description }
}

/// A download, checked before anything in it is used.
struct Package {
    let url: String
    let sha256: String
    let folder: String
    let bytes: Int64

    var installed: Bool { FileManager.default.fileExists(atPath: models.appendingPathComponent(folder).path) }

    static let engine = Package(
        url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/v1.13.8/sherpa-onnx-v1.13.8-osx-universal2-shared-lib.tar.bz2",
        sha256: "c1cca5b4a1867543e27d42fbea513983e73f629d0aa53b43b51555a71d2108d9",
        folder: "sherpa-onnx-v1.13.8-osx-universal2-shared-lib", bytes: 18_819_320)
    static let voice = Package(
        url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2",
        sha256: "82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427",
        folder: "sherpa-onnx-supertonic-3-tts-int8-2026-05-11", bytes: 128_774_318)
}

let packages = [Package.engine, Package.voice]

/// Downloads to a file, reporting how many bytes have arrived.
final class Download: NSObject, URLSessionDownloadDelegate {
    private let done = DispatchSemaphore(value: 0)
    private let destination: URL
    private let progress: (Int64) -> Void
    private var failure: Error?

    init(to destination: URL, progress: @escaping (Int64) -> Void) {
        self.destination = destination
        self.progress = progress
    }

    func run(_ url: URL) throws {
        let session = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: nil)
        session.downloadTask(with: url).resume()
        done.wait()
        session.finishTasksAndInvalidate()
        if let failure { throw failure }
    }

    func urlSession(_: URLSession, downloadTask _: URLSessionDownloadTask, didWriteData _: Int64, totalBytesWritten written: Int64, totalBytesExpectedToWrite _: Int64) {
        progress(written)
    }

    func urlSession(_: URLSession, downloadTask task: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        do {
            let status = (task.response as? HTTPURLResponse)?.statusCode ?? 0
            guard status == 200 else { throw Failure("HTTP \(status)") }
            try? FileManager.default.removeItem(at: destination)
            try FileManager.default.moveItem(at: location, to: destination)
        } catch {
            failure = error
        }
    }

    func urlSession(_: URLSession, task _: URLSessionTask, didCompleteWithError error: Error?) {
        if let error { failure = error }
        done.signal()
    }
}

func sha256(of file: URL) throws -> String {
    let handle = try FileHandle(forReadingFrom: file)
    defer { try? handle.close() }
    var hash = SHA256()
    while let chunk = try handle.read(upToCount: 1 << 20), !chunk.isEmpty { hash.update(data: chunk) }
    return hash.finalize().map { String(format: "%02x", $0) }.joined()
}

/// Unpacks next to the models folder's other contents, and moves the result in only when it is complete.
func install(_ package: Package, progress: @escaping (Int64) -> Void) throws {
    let files = FileManager.default
    let folder = models.appendingPathComponent(package.folder, isDirectory: true)
    let work = models.appendingPathComponent(".\(package.folder)", isDirectory: true)
    // Left by a download that was cut short.
    try? files.removeItem(at: work)
    try files.createDirectory(at: work, withIntermediateDirectories: true)
    defer { try? files.removeItem(at: work) }
    let archive = work.appendingPathComponent("package.tar.bz2")
    try Download(to: archive, progress: progress).run(URL(string: package.url)!)
    guard try sha256(of: archive) == package.sha256 else { throw Failure("\(package.folder) is not the expected file") }
    let tar = Process()
    tar.executableURL = URL(fileURLWithPath: "/usr/bin/tar")
    tar.arguments = ["-xjf", archive.path, "-C", work.path]
    try tar.run()
    tar.waitUntilExit()
    guard tar.terminationStatus == 0 else { throw Failure("tar failed on \(package.folder)") }
    try files.moveItem(at: work.appendingPathComponent(package.folder), to: folder)
}

/// Mónica's voices: how much of each Supertonic voice goes into them, and their pace. «La paisa» is lower,
/// breathier and takes her time. The same numbers are in the
/// Windows and Linux app (`windows/src/engine/monicaVoice.ts`), so she sounds the same everywhere.
let recipes: [(pace: Float, mix: [(voice: Int, weight: Float)])] = [(1, [(0, 0.5), (4, 0.3), (1, 0.2)]), (0.92, [(4, 0.8), (1, 0.2)])]

/// voice.bin: six Int64 (voices, 50, 256, voices, 8, 16), then every voice's first block and every voice's second.
func blendedVoices(from original: Data) throws -> Data {
    let dims = original.prefix(48).withUnsafeBytes { raw in (0..<6).map { Int(raw.loadUnaligned(fromByteOffset: $0 * 8, as: Int64.self)) } }
    guard original.count > 48, dims[0] == dims[3] else { throw Failure("unexpected voice.bin") }
    let voices = dims[0], first = dims[1] * dims[2], second = dims[4] * dims[5]
    guard original.count == 48 + 4 * voices * (first + second), recipes.allSatisfy({ $0.mix.allSatisfy { $0.voice < voices } }) else { throw Failure("unexpected voice.bin") }
    let values = original.dropFirst(48).withUnsafeBytes { raw in (0..<voices * (first + second)).map { raw.loadUnaligned(fromByteOffset: $0 * 4, as: Float.self) } }
    let count = recipes.count
    var blend = [Float](repeating: 0, count: count * (first + second))
    for (index, recipe) in recipes.enumerated() {
        for (voice, weight) in recipe.mix {
            for i in 0..<first { blend[index * first + i] += weight * values[voice * first + i] }
            for i in 0..<second { blend[count * first + index * second + i] += weight * values[voices * first + voice * second + i] }
        }
    }
    var out = Data()
    for size in [count, dims[1], dims[2], count, dims[4], dims[5]] { withUnsafeBytes(of: Int64(size)) { out.append(contentsOf: $0) } }
    blend.withUnsafeBytes { out.append(contentsOf: $0) }
    return out
}

final class MonicaVoice {
    private typealias Create = @convention(c) (UnsafePointer<SherpaOnnxOfflineTtsConfig>) -> OpaquePointer?
    private typealias Generate = @convention(c) (OpaquePointer, UnsafePointer<CChar>, UnsafePointer<SherpaOnnxGenerationConfig>,
                                                 SherpaOnnxGeneratedAudioProgressCallbackWithArg?, UnsafeMutableRawPointer?) -> UnsafePointer<SherpaOnnxGeneratedAudio>?
    private typealias Release = @convention(c) (UnsafePointer<SherpaOnnxGeneratedAudio>) -> Void

    private let tts: OpaquePointer
    private let generate: Generate
    private let release: Release
    /// More steps sound better. A Mac that cannot keep up gets fewer, so she never stops between sentences.
    private var steps: Int32 = 8

    init() throws {
        let libraries = models.appendingPathComponent(Package.engine.folder).appendingPathComponent("lib")
        // The second one needs the first, and finds it because it is already open.
        guard dlopen(libraries.appendingPathComponent("libonnxruntime.dylib").path, RTLD_NOW | RTLD_GLOBAL) != nil,
              let api = dlopen(libraries.appendingPathComponent("libsherpa-onnx-c-api.dylib").path, RTLD_NOW),
              let create = dlsym(api, "SherpaOnnxCreateOfflineTts"),
              let generate = dlsym(api, "SherpaOnnxOfflineTtsGenerateWithConfig"),
              let release = dlsym(api, "SherpaOnnxDestroyOfflineTtsGeneratedAudio") else { throw Failure(String(cString: dlerror())) }
        self.generate = unsafeBitCast(generate, to: Generate.self)
        self.release = unsafeBitCast(release, to: Release.self)

        let folder = models.appendingPathComponent(Package.voice.folder)
        let blend = models.appendingPathComponent("monica-voice.bin")
        try blendedVoices(from: Data(contentsOf: folder.appendingPathComponent("voice.bin"))).write(to: blend, options: .atomic)

        var held: [UnsafeMutablePointer<CChar>] = []
        defer { held.forEach { free($0) } }
        func c(_ text: String) -> UnsafePointer<CChar>? {
            guard let copy = strdup(text) else { return nil }
            held.append(copy)
            return UnsafePointer(copy)
        }
        func file(_ name: String) -> UnsafePointer<CChar>? { c(folder.appendingPathComponent(name).path) }
        var config = SherpaOnnxOfflineTtsConfig()
        config.model.supertonic.duration_predictor = file("duration_predictor.int8.onnx")
        config.model.supertonic.text_encoder = file("text_encoder.int8.onnx")
        config.model.supertonic.vector_estimator = file("vector_estimator.int8.onnx")
        config.model.supertonic.vocoder = file("vocoder.int8.onnx")
        config.model.supertonic.tts_json = file("tts.json")
        config.model.supertonic.unicode_indexer = file("unicode_indexer.bin")
        config.model.supertonic.voice_style = c(blend.path)
        config.model.num_threads = 2
        config.model.provider = c("cpu")
        config.max_num_sentences = 1
        guard let tts = unsafeBitCast(create, to: Create.self)(&config) else { throw Failure("the voice did not load") }
        self.tts = tts
    }

    /// Blocks while it works. `wanted` is asked along the way, to drop a sentence nobody will hear.
    func speak(_ text: String, voice: Int, wanted: @escaping () -> Bool, _ body: (UnsafeBufferPointer<Float>, Double) -> Void) {
        let language = strdup(#"{"lang": "es"}"#)
        defer { free(language) }
        var config = SherpaOnnxGenerationConfig()
        let voice = recipes.indices.contains(voice) ? voice : 0
        config.sid = Int32(voice)
        config.speed = recipes[voice].pace
        config.num_steps = steps
        config.extra = UnsafePointer(language)
        final class Question { let ask: () -> Bool; init(_ ask: @escaping () -> Bool) { self.ask = ask } }
        let question = Question(wanted)
        let began = Date()
        let audio = withExtendedLifetime(question) {
            generate(tts, text, &config, { _, _, _, context in Unmanaged<Question>.fromOpaque(context!).takeUnretainedValue().ask() ? 1 : 0 },
                     Unmanaged.passUnretained(question).toOpaque())
        }
        guard let audio else { return }
        defer { release(audio) }
        let rate = Double(audio.pointee.sample_rate)
        let seconds = Double(audio.pointee.n) / max(1, rate)
        if seconds > 1, seconds < 1.5 * Date().timeIntervalSince(began) { steps = 5 }
        body(UnsafeBufferPointer(start: audio.pointee.samples, count: Int(audio.pointee.n)), rate)
    }
}

// MARK: - Siri

var siri: AVSpeechSynthesisVoice?
for _ in 0..<80 {
    siri = AVSpeechSynthesisVoice.speechVoices().first { $0.identifier == siriVoice }
    if siri != nil { break }
    RunLoop.current.run(until: Date().addingTimeInterval(0.05))
}
if siri == nil { siri = AVSpeechSynthesisVoice(language: "es-ES") }

func floatSamples(_ pcm: AVAudioPCMBuffer) -> [Float] {
    let n = Int(pcm.frameLength)
    if let f = pcm.floatChannelData { return Array(UnsafeBufferPointer(start: f[0], count: n)) }
    if let i = pcm.int16ChannelData { return UnsafeBufferPointer(start: i[0], count: n).map { Float($0) / 32768 } }
    if let i = pcm.int32ChannelData { return UnsafeBufferPointer(start: i[0], count: n).map { Float($0) / 2147483648 } }
    return []
}

// MARK: - The queue

let synth = AVSpeechSynthesizer()
let voiceQueue = DispatchQueue(label: "studio.volm.voice.monica", qos: .userInitiated)
var monica: MonicaVoice?
/// Her voice is about to be ready; sentences wait for it.
var loading = false
var queue: [(id: Int, text: String, spoken: String, voice: Int)] = []
var busy = false
/// Read from the voice queue as well, to abandon a sentence after "stop".
let generationLock = NSLock()
var generationValue = 0
var generation: Int {
    get { generationLock.lock(); defer { generationLock.unlock() }; return generationValue }
    set { generationLock.lock(); generationValue = newValue; generationLock.unlock() }
}

func finish(_ id: Int, _ gen: Int) {
    guard gen == generation else { return }
    emit(["ev": "end", "id": id])
    busy = false
    next()
}

func next() {
    guard !busy, !loading, !queue.isEmpty else { return }
    let item = queue.removeFirst()
    busy = true
    let gen = generation
    if let monica {
        voiceQueue.async {
            monica.speak(item.spoken, voice: item.voice, wanted: { gen == generation }) { samples, rate in
                if gen == generation { emitPCM(item.id, samples, rate: rate) }
            }
            DispatchQueue.main.async { finish(item.id, gen) }
        }
        return
    }
    let utterance = AVSpeechUtterance(string: item.text)
    utterance.voice = siri
    synth.write(utterance) { buffer in
        guard gen == generation, let pcm = buffer as? AVAudioPCMBuffer else { return }
        if pcm.frameLength == 0 {
            DispatchQueue.main.async { finish(item.id, gen) }
            return
        }
        floatSamples(pcm).withUnsafeBufferPointer { emitPCM(item.id, $0, rate: pcm.format.sampleRate) }
    }
}

func handle(_ line: String) {
    guard let data = line.data(using: .utf8),
          let msg = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
          let cmd = msg["cmd"] as? String else { return }
    switch cmd {
    case "speak":
        guard let id = msg["id"] as? Int, let text = msg["text"] as? String else { return }
        queue.append((id, text, msg["spoken"] as? String ?? text, msg["voice"] as? Int ?? 0))
        next()
    case "stop":
        generation += 1
        queue.removeAll()
        synth.stopSpeaking(at: .immediate)
        busy = false
    default:
        break
    }
}

DispatchQueue.global().async {
    while let line = readLine() {
        DispatchQueue.main.async { handle(line) }
    }
    exit(0)
}

emit(["ev": "ready", "voice": siri?.identifier ?? ""])

/// Downloads whatever is missing, then hands the next sentence to her own voice.
func loadMonica() {
    var voice: MonicaVoice?
    do {
        let missing = packages.filter { !$0.installed }
        let total = missing.reduce(0) { $0 + $1.bytes }
        var before: Int64 = 0, reported = -1
        for package in missing {
            try install(package) { bytes in
                let percent = Int(100 * (before + bytes) / total)
                guard percent > reported else { return }
                reported = percent
                emit(["ev": "progress", "value": Double(percent) / 100])
            }
            before += package.bytes
        }
        voice = try MonicaVoice()
        emit(["ev": "ready", "voice": "Mónica"])
    } catch {
        emit(["ev": "warn", "msg": "Mónica's own voice is not available, using Siri: \(error)"])
    }
    emit(["ev": "progress", "value": 1])
    DispatchQueue.main.async {
        monica = voice
        loading = false
        next()
    }
}

if !onlySiri {
    // Already here: it takes a moment to load, not worth a sentence in another voice.
    loading = packages.allSatisfy(\.installed)
    DispatchQueue.global(qos: .userInitiated).async(execute: loadMonica)
}
RunLoop.main.run()
