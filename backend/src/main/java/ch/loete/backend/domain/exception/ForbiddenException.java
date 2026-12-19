package ch.loete.backend.domain.exception;

/**
 * Exception für fehlende Berechtigungen.
 *
 * <p>Wird geworfen, wenn ein authentifizierter Benutzer eine Aktion auf einer Ressource ausführen
 * möchte, die ihm nicht gehört (z.B. das Bearbeiten eines fremden Events). Resultiert in einem
 * HTTP-403-Response.
 */
public class ForbiddenException extends RuntimeException {

  /**
   * Erstellt eine neue ForbiddenException mit einer Fehlermeldung.
   *
   * @param message die Fehlermeldung
   */
  public ForbiddenException(String message) {
    super(message);
  }
}
