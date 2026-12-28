{
  description = "gg - spec driven development tool";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs =
    { self, nixpkgs }:
    let
      systems = [
        "aarch64-darwin"
        "x86_64-darwin"
        "aarch64-linux"
        "x86_64-linux"
      ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
      # The files the dependencies are installed from: only they change the dependencies.
      manifest = nixpkgs.lib.fileset.toSource {
        root = ./.;
        fileset = nixpkgs.lib.fileset.unions [
          ./package.json
          ./bun.lock
        ];
      };
    in
    {
      packages = forAllSystems (pkgs: rec {
        # The dependencies bun.lock locks, for every platform, so that one hash holds on all.
        dependencies = pkgs.stdenvNoCC.mkDerivation {
          name = "gg-dependencies";
          src = manifest;
          nativeBuildInputs = [ pkgs.bun ];
          dontConfigure = true;
          dontFixup = true;
          buildPhase = ''
            export HOME=$TMPDIR
            bun install --frozen-lockfile --production --ignore-scripts --no-progress --no-cache --os='*' --cpu='*'
          '';
          installPhase = ''
            mkdir -p $out
            cp -R node_modules $out/node_modules
          '';
          outputHashMode = "recursive";
          outputHashAlgo = "sha256";
          outputHash = "sha256-b0O33pZQ1T/YjrnQD/E4dFkxqlennMcm34yLZgLb4H0=";
        };

        # The gg binary: the typescript src compiled, with bun, into one executable.
        default = pkgs.stdenvNoCC.mkDerivation {
          pname = "gg";
          version = "0.1.0";
          src = self;
          nativeBuildInputs = [ pkgs.bun ];
          dontConfigure = true;
          # A compiled executable carries its program after its code: stripping it loses it.
          dontStrip = true;
          dontFixup = true;
          buildPhase = ''
            export HOME=$TMPDIR
            cp -R ${dependencies}/node_modules node_modules
            chmod -R u+w node_modules
            # The project files gg runs, such as the step definitions of its bdds, resolve their
            # packages and paths as bun does: from their package.json and tsconfig.json.
            bun build --compile src/main.ts --compile-autoload-package-json --compile-autoload-tsconfig --outfile gg
            # gg's agent skill, generated from its commands by crust's skills extension as
            # `crust build` has it written: gg reads it from skills/ next to its binary.
            CRUST_INTERNAL_SNAPSHOT_PATH=$TMPDIR/snapshot.json CRUST_INTERNAL_BUILD_OUT_DIR=$PWD ./gg
          '';
          installPhase = ''
            mkdir -p $out/bin
            cp gg $out/bin/gg
            cp -R skills $out/bin/skills
          '';
        };
      });

      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell {
          packages = with pkgs; [
            bun
            nodejs
            gnumake
          ];
        };
      });
    };
}
