export interface TopicCounts {
  /** Name of the region the cluster is in. */
  region: string;
  /** Projects in the cluster. */
  size: number;
  topics: Map<string, number>;
}

/** A topic on fewer projects than this says nothing about the whole cluster. */
const MIN_PROJECTS = 6;
/** A cluster whose best topic covers less than this has no one theme to name. */
const CLEAR = 0.05;
/** A second topic joins the name when it is nearly as telling as the first. */
const SECOND = 0.42;
/** The least a topic must score, against the first, to stand for a cluster by
    itself. Lower than this and React's own cluster is called Angular. */
const FRESH = 0.3;
const LONGEST = 26;

/** Topics that describe a project's status or its host, not its subject. */
const NOISE = new Set(
  ('hacktoberfest awesome awesome-list open-source opensource free tool tools library framework project app application ' +
    'github git-repository good-first-issue contributions-welcome hacktoberfest2020 hacktoberfest2021 hacktoberfest2022 ' +
    'hacktoberfest-accepted flavortown demo example examples tutorial learning beginner-friendly software package ' +
    'development programming code python3 cross-platform self-hosted selfhosted lightweight simple fast modern lists list ' +
    'resources collection cheatsheet javascript-library python-library go-library utility utilities wrapper').split(' '),
);

/** How a topic is written when it is not simply capitalised. */
const WRITTEN: Record<string, string> = Object.fromEntries(
  (
    'ai=AI|llm=LLMs|llms=LLMs|large-language-models=LLMs|ai-agents=AI agents|ai-agent=AI agents|agent=AI agents|agents=AI agents|' +
    'mcp=MCP|mcp-server=MCP servers|model-context-protocol=MCP|rag=RAG|nlp=NLP|natural-language-processing=NLP|gpt=GPT|chatgpt=ChatGPT|openai=OpenAI|' +
    'claude-code=Claude Code|ios=iOS|macos=macOS|osx=macOS|swiftui=SwiftUI|uikit=UIKit|swift=Swift|cocoapods=CocoaPods|objective-c=Objective-C|' +
    'ebpf=eBPF|bpf=eBPF|os=Operating systems|osdev=OS development|operating-system=Operating systems|kernel=Kernels|linux-kernel=Linux kernel|' +
    'css=CSS|scss=SCSS|sass=Sass|html=HTML|html5=HTML5|svg=SVG|javascript=JavaScript|typescript=TypeScript|nodejs=Node.js|node=Node.js|node-js=Node.js|' +
    'reactjs=React|react-native=React Native|nextjs=Next.js|vue=Vue|vuejs=Vue|vue3=Vue|vuejs2=Vue|nuxt=Nuxt|nuxtjs=Nuxt|angularjs=AngularJS|jquery=jQuery|jquery-plugin=jQuery plugins|' +
    'php=PHP|php-library=PHP|wordpress=WordPress|wordpress-plugin=WordPress plugins|wordpress-theme=WordPress themes|laravel=Laravel|laravel-package=Laravel packages|' +
    'sql=SQL|mysql=MySQL|postgresql=PostgreSQL|postgres=PostgreSQL|sqlite=SQLite|sqlite3=SQLite|mongodb=MongoDB|nosql=NoSQL|graphql=GraphQL|orm=ORMs|jdbc=JDBC|jpa=JPA|' +
    'api=APIs|rest-api=REST APIs|rest=REST APIs|restful-api=REST APIs|grpc=gRPC|http=HTTP|http-client=HTTP clients|oauth2=OAuth|oauth=OAuth|jwt=JWT|tls=TLS|ssl=TLS|ssh=SSH|dns=DNS|vpn=VPNs|tcp=TCP|udp=UDP|mqtt=MQTT|' +
    'json=JSON|yaml=YAML|xml=XML|csv=CSV|pdf=PDF|cli=Command-line tools|command-line=Command-line tools|command-line-tool=Command-line tools|tui=Terminal apps|gui=Desktop interfaces|' +
    'r=R|rstats=R|r-package=R packages|cran=R packages|ggplot2=ggplot2|c=C|cpp=C++|cplusplus=C++|c-plus-plus=C++|csharp=C#|c-sharp=C#|fsharp=F#|dotnet=.NET|dotnet-core=.NET|dotnetcore=.NET|net=.NET|aspnetcore=ASP.NET|asp-net-core=ASP.NET|aspnet-core=ASP.NET|wpf=WPF|' +
    'k8s=Kubernetes|kubernetes=Kubernetes|kubernetes-operator=Kubernetes operators|aws=AWS|aws-lambda=AWS Lambda|gcp=Google Cloud|google-cloud=Google Cloud|devops=DevOps|devsecops=DevSecOps|ci=CI|ci-cd=CI/CD|cicd=CI/CD|' +
    '3d=3D|3d-printing=3D printing|3d-printer=3D printing|3d-reconstruction=3D reconstruction|3d-graphics=3D graphics|2d=2D|opengl=OpenGL|webgl=WebGL|webgpu=WebGPU|vulkan=Vulkan|threejs=three.js|gamedev=Game development|game-development=Game development|game-engine=Game engines|game=Games|games=Games|' +
    'ros=ROS|ros2=ROS|slam=SLAM|lidar=Lidar|cnn=Neural networks|convolutional-neural-networks=Neural networks|neural-network=Neural networks|neural-networks=Neural networks|gan=GANs|gans=GANs|generative-adversarial-network=GANs|pytorch=PyTorch|tensorflow=TensorFlow|ocr=OCR|yolo=YOLO|yolov5=YOLO|asr=Speech recognition|tts=Text to speech|text-to-speech=Text to speech|' +
    'gpu=GPUs|cuda=CUDA|fpga=FPGAs|cpu=CPUs|riscv=RISC-V|risc-v=RISC-V|esp32=ESP32|esp8266=ESP8266|iot=IoT|stm32=STM32|usb=USB|sdr=Software radio|ham-radio=Ham radio|raspberry-pi=Raspberry Pi|' +
    'vscode=VS Code|vscode-extension=VS Code extensions|visual-studio-code=VS Code|vscode-theme=VS Code themes|neovim=Neovim|neovim-plugin=Neovim plugins|nvim=Neovim|vim=Vim|vim-plugin=Vim plugins|emacs=Emacs|zsh=Zsh|tmux=tmux|latex=LaTeX|jupyter=Jupyter|jupyter-notebook=Jupyter|' +
    'ui=UI components|ui-components=UI components|ui-library=UI components|component-library=UI components|components=UI components|design-system=Design systems|ux=UX|' +
    'osint=OSINT|ctf=CTFs|pentesting=Penetration testing|penetration-testing=Penetration testing|pentest=Penetration testing|xss=XSS|redteam=Red teaming|red-team=Red teaming|cve=Vulnerabilities|v2ray=V2Ray|' +
    'elixir=Elixir|jvm=JVM|gradle-plugin=Gradle plugins|babel-plugin=Babel plugins|eslint-plugin=ESLint plugins|eslint=ESLint|webpack-plugin=webpack plugins|webpack=webpack|npm=npm|' +
    'cms=CMSs|crm=CRMs|erp=ERPs|seo=SEO|rss=RSS|nft=NFTs|defi=DeFi|web3=Web3|ffmpeg=FFmpeg|mpv=mpv|midi=MIDI|vst=Audio plugins|qt=Qt|gtk=GTK|qml=Qt|electron=Electron|' +
    'nlp-machine-learning=NLP|ml=Machine learning|mlops=MLOps|leetcode=LeetCode|algorithms=Algorithms|algorithms-and-data-structures=Algorithms|java-8=Java|golang=Go|go=Go|perl6=Raku|ocaml=OCaml|lisp=Lisp|wasm=WebAssembly|webassembly=WebAssembly|nixos=NixOS|nix=Nix|dotfiles=Dotfiles|rice=Dotfiles|' +
    'spring-boot=Spring Boot|springboot=Spring Boot|spring=Spring|spring-cloud=Spring Cloud|android-library=Android libraries|android-app=Android apps|jetpack-compose=Jetpack Compose|compose-multiplatform=Compose Multiplatform|kotlin-multiplatform=Kotlin Multiplatform|kotlin-android=Android|' +
    'ruby-on-rails=Rails|rails=Rails|rubygem=Ruby gems|ruby-gem=Ruby gems|gis=GIS|openstreetmap=OpenStreetMap|gps=GPS|bioinformatics=Bioinformatics|genomics=Genomics|single-cell=Single-cell biology|eeg=EEG|mri=MRI|' +
    'homeassistant=Home Assistant|home-assistant=Home Assistant|homekit=HomeKit|minecraft=Minecraft|minecraft-mod=Minecraft mods|minecraft-plugin=Minecraft plugins|bukkit=Minecraft plugins|spigot=Minecraft plugins|unity=Unity|unity3d=Unity|unreal-engine=Unreal Engine|unreal-engine-4=Unreal Engine|ue4=Unreal Engine|ue5=Unreal Engine|godot-engine=Godot|' +
    'hexo-theme=Hexo themes|hexo=Hexo|hugo-theme=Hugo themes|jekyll-theme=Jekyll themes|static-site-generator=Static sites|telegram-bot=Telegram bots|discord-bot=Discord bots|discord-js=Discord bots|whatsapp=WhatsApp|youtube=YouTube|youtube-downloader=YouTube downloaders|adblock=Ad blocking|' +
    'cfd=Fluid simulation|activerecord=Active Record|fivem=FiveM|arkit=ARKit|retrofit2=Retrofit|layoutmanager=RecyclerView|recyclerview=RecyclerView|tensorrt=TensorRT|uicollectionview=UICollectionView|material3=Material Design|material-design=Material Design|comfyui=ComfyUI|openwrt=OpenWrt|p2p=Peer to peer|yii2=Yii|yii=Yii|nerf=NeRF|mlx=MLX|fdroid=F-Droid|ffxiv=Final Fantasy XIV|exoplayer=ExoPlayer|ddd=Domain-driven design|domain-driven-design=Domain-driven design|github-actions=GitHub Actions|github-action=GitHub Actions|rspec=RSpec|imgui=Dear ImGui|unet=U-Net|wow=World of Warcraft|world-of-warcraft=World of Warcraft|warcraft=World of Warcraft|coreml=Core ML|avfoundation=AVFoundation|bugbounty=Bug bounties|bug-bounty=Bug bounties|font=Fonts|fonts=Fonts|typeface=Fonts|openvpn=OpenVPN|sbt=sbt|mvvm=MVVM|viewpager=ViewPager|juce=Audio plugins|php7=PHP|php8=PHP|programming-language=Programming languages|database=Databases|databases=Databases|chrome-extension=Chrome extensions|chrome-extensions=Chrome extensions|browser-extension=Browser extensions|compiler=Compilers|compilers=Compilers|emulator=Emulators|emulation=Emulators|emulators=Emulators|gameboy=Game Boy|nintendo-switch=Nintendo Switch|nintendo=Nintendo|homebrew=Homebrew|tailwindcss=Tailwind CSS|gnome=GNOME|gnome-shell=GNOME|magisk-module=Magisk|quant=Trading|quantitative-trading=Trading|stable-diffusion=Stable Diffusion|imagenet=Image models|image-classification=Image models|resume=Résumés|cv=Résumés|spatial=Spatial data|view=Custom views|coroutines=Coroutines|firefox-theme=Firefox themes|codex=Codex|xcode-plugin=Xcode|xcode-extension=Xcode|xcode=Xcode|sketch-plugin=Sketch plugins|intellij-plugin=IntelliJ plugins|big-data=Big data|c2=Command and control|red-teaming=Red teaming|llama=Llama|flink=Flink|git=Git|video=Video|camera=Cameras|compose=Jetpack Compose|robot=Robotics|robotics=Robotics|mri-brain=MRI|recyclerview-adapter=RecyclerView|android-ui=Android UI|apache-spark=Spark|elixir-lang=Elixir|magento2=Magento|magento=Magento|android-application=Android apps|julia-language=Julia|text-to-image=Image generation|image-generation=Image generation|trading-bot=Trading|music-player=Music players|downloader=Downloaders|finance=Finance|icons=Icons|electron-app=Electron'
  )
    .split('|')
    .map((pair) => pair.split('=') as [string, string]),
);

const written = (topic: string) => WRITTEN[topic] ?? topic[0].toUpperCase() + topic.slice(1).replaceAll('-', ' ');

/** A language is never the whole subject of a cluster that has a better one. */
const LANGUAGES = new Set('TypeScript JavaScript Python Java Kotlin Go Rust Ruby PHP Swift C C++ C# Scala HTML CSS SQL'.split(' '));

/** Lower-case the first word of a plain phrase, so it reads after "and". */
const inside = (topic: string) => {
  const w = written(topic);
  return WRITTEN[topic] || !topic.includes('-') ? w : w[0].toLowerCase() + w.slice(1);
};

const overlap = (a: string, b: string) => {
  const words = (s: string) => new Set(s.toLowerCase().replace(/s\b/g, '').split(/[\s.-]+/));
  const [x, y] = [words(a), words(b)];
  return [...x].some((w) => y.has(w));
};

/**
 * One name per cluster, all different, or '' where a cluster has no clear theme.
 *
 * A topic scores by how common it is in the cluster times how much rarer it is
 * elsewhere, so "python" loses to "speech recognition" where both are common.
 */
export function nameClusters(clusters: readonly TopicCounts[]): string[] {
  const total = clusters.reduce((n, c) => n + c.size, 0);
  const everywhere = new Map<string, number>();
  for (const c of clusters) for (const [t, n] of c.topics) everywhere.set(t, (everywhere.get(t) ?? 0) + n);

  // Different spellings of a subject count together: k8s and kubernetes.
  const ranked = clusters.map((c) => {
    const bySubject = new Map<string, { topic: string; n: number; score: number }>();
    for (const [topic, n] of c.topics) {
      if (n < MIN_PROJECTS || NOISE.has(topic)) continue;
      const share = n / c.size;
      const score = share * Math.log(share / ((everywhere.get(topic) ?? n) / total));
      const name = written(topic);
      const had = bySubject.get(name);
      if (!had) bySubject.set(name, { topic, n, score });
      else bySubject.set(name, { topic: had.score > score ? had.topic : topic, n: had.n + n, score: had.score + score * 0.5 });
    }
    return [...bySubject.values()].sort((a, b) => b.score - a.score);
  });

  const used = new Set<string>();
  const names = clusters.map(() => '');
  // The clearest clusters choose first, so they get the short names.
  const order = ranked.map((r, i) => ({ i, best: r[0]?.score ?? 0 })).sort((a, b) => b.best - a.best);
  for (const { i } of order) {
    const [first, ...rest] = ranked[i];
    if (!first || first.n / clusters[i].size < CLEAR) continue;
    const one = written(first.topic);
    const pairs = rest
      .filter((r) => !overlap(one, written(r.topic)))
      .map((r) => ({ name: `${one} and ${inside(r.topic)}`, score: r.score }))
      .filter((p) => p.name.length <= LONGEST);
    // Inside "Android and Kotlin", "Android and RecyclerView" is just RecyclerView.
    const said = clusters[i].region.toLowerCase().includes(one.toLowerCase().replace(/s$/, ''));
    const fresh = rest
      .slice(0, 2)
      .filter((r) => r.score > first.score * FRESH && !clusters[i].region.toLowerCase().includes(written(r.topic).toLowerCase()))
      .map((r) => written(r.topic))
      .filter((name) => !LANGUAGES.has(name));
    const wanted = said && fresh.length > 0 ? fresh : pairs[0] && pairs[0].score > first.score * SECOND ? [pairs[0].name, one] : [one, pairs[0]?.name];
    const others = [...pairs.slice(1).map((p) => p.name), ...rest.map((r) => written(r.topic))];
    const name = [...wanted, ...others].find((n) => n && !used.has(n));
    if (!name) continue;
    used.add(name);
    names[i] = name;
  }
  return names;
}
