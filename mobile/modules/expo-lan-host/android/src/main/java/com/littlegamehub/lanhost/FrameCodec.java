package com.littlegamehub.lanhost;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.*;
/** Private AF_UNIX protocol. No framing ambiguity, partial reads or replacement UTF-8. */
public final class FrameCodec {
  public static final int MAX_BYTES = 65536;
  private FrameCodec() {}
  public static String read(InputStream in) throws IOException {
    DataInputStream data = new DataInputStream(in);
    int size = data.readInt();
    if (size < 1 || size > MAX_BYTES) throw new IOException("Invalid control frame length");
    byte[] bytes = new byte[size]; data.readFully(bytes);
    try { return StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
      .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString(); }
    catch (CharacterCodingException e) { throw new IOException("Invalid control UTF-8", e); }
  }
  public static void write(OutputStream out, String value) throws IOException {
    byte[] bytes = value.getBytes(StandardCharsets.UTF_8);
    if (bytes.length < 1 || bytes.length > MAX_BYTES) throw new IOException("Invalid control frame length");
    DataOutputStream data = new DataOutputStream(out); data.writeInt(bytes.length); data.write(bytes); data.flush();
  }
}
