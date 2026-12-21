// Embedded for offline use. Local files cannot reliably fetch their siblings.
const sampleLog = `[18:42:01] [Server thread/INFO]: Starting minecraft server version 1.21.1
[18:42:01] [Server thread/INFO]: Loading properties
[18:42:02] [Server thread/INFO]: Preparing level "lantern_valley"
[18:42:02] [Server thread/DEBUG]: Loading spawn chunks
[18:42:04] [Server thread/INFO]: Done (2.153s)! For help, type "help"
[18:42:09] [Server thread/INFO]: BirchFox joined the game
[18:42:15] [Server thread/WARN]: Can't keep up! Is the server overloaded?
[18:42:16] [Server thread/DEBUG]: Saving player data
[18:42:16] [Server thread/ERROR]: Failed to save chunk [12, -4]
java.io.IOException: No space left on device
    at example.world.ChunkWriter.write(ChunkWriter.java:42)

[18:42:19] [Server thread/WARN]: Can't keep up! Is the server overloaded?
[18:42:20] [Server thread/ERROR]: Failed to save chunk [12, -4]
[18:42:21] [Server thread/ERROR]: Failed to save chunk [15, -4]
[18:42:22] [Server thread/INFO]: Saving the game
[18:42:22] [Server thread/DEBUG]: Saving player data
[18:42:23] [Server thread/ERROR]: Failed to save chunk [12, -4]
[18:42:24] [Server thread/WARN]: Can't keep up! Is the server overloaded?
[18:42:27] [Server thread/INFO]: BirchFox left the game
[18:42:28] [Server thread/ERROR]: Failed to save chunk [12, -4]
[18:42:29] [Server thread/INFO]: Stopping server`;
